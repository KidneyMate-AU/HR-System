import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/lib/auth/actions";
import type { Database } from "@/lib/database.types";
import { DOCUMENT_BUCKET } from "@/lib/documents/rules";
import { finalizeUpload, prepareUpload, type Actor } from "@/lib/documents/service";
import { renderMergeFields } from "@/lib/email/merge";
import { enqueueDocumentSync } from "@/lib/drive/sync";
import { renderEmail } from "@/lib/email/templates";
import { sendEmail } from "@/lib/email/send";
import { notifyUser } from "@/lib/notifications/notify";
import { getLogoDataUrlWith } from "@/lib/settings/logo-service";
import { AGREEMENT_TYPE_LABELS, type AgreementType } from "./types";
import { parseOfferMarkdown, type OfferBlock } from "./markdown";
import {
  companyDetailsLines,
  feeTermsForMerge,
  type FeeTerms,
  mergeDraftBody,
  OFFER_MERGE_FIELDS,
  offerMergeValues,
  type OfferProfile,
  renderOfferBody,
  type OrgSettingsRow,
} from "./merge-values";
import { renderOfferPdf } from "./pdf";
import { parseSignatureDataUrl, SIGNATURE_ERROR } from "./signature";

type Db = SupabaseClient<Database>;


export const GENERIC_ERROR = "Something went wrong. Please try again.";
export const ANSWERED = "This offer has already been answered.";
export const NOT_ISSUABLE = "Offers can't be issued to suspended or archived employees.";
export const MAX_OFFER_CHARS = 20000;
const TOO_LONG = "Offers can be at most 20,000 characters.";

export type OfferDeps = {
  /** The signed-in admin's own client: RLS applies and the audit log records them. */
  user: Db;
  /** The service-role client, used only after the caller has been verified as an admin. */
  service: Db;
  /** The staff portal origin, for links in the email. */
  origin: string;
};

/** Preview data for the editor: parsed blocks plus any merge field the offer doesn't know. */
export function previewOfferBody(bodyMd: string, values?: Record<string, string>): { blocks: OfferBlock[]; unknownFields: string[] } {
  const known = values ?? Object.fromEntries(OFFER_MERGE_FIELDS.map((f) => [f, ""]));
  const unknownFields = renderMergeFields(bodyMd, Object.fromEntries(OFFER_MERGE_FIELDS.map((f) => [f, ""])), (s) => s).unknownFields;
  const { text } = renderOfferBody(bodyMd, known);
  return { blocks: parseOfferMarkdown(text), unknownFields };
}

type Context = { profile: OfferProfile; org: OrgSettingsRow; fees: FeeTerms | null };

/** The org's calendar date (yyyy-mm-dd) for an instant, for picking the fee terms in effect. */
function orgDate(d: Date, tz: string): string {
  try {
    return d.toLocaleDateString("en-CA", { timeZone: tz });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

async function loadContext(service: Db, employeeId: string, today: Date): Promise<Context | null> {
  const { data, error } = await service
    .from("employees")
    .select("*, departments(id, name, archived_at), app_users!inner(full_name)")
    .eq("id", employeeId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the employee: ${error.message}`);
  if (!data) return null;
  const { data: org, error: orgError } = await service.from("org_settings").select("*").eq("id", true).maybeSingle();
  if (orgError || !org) throw new Error("Could not load the organisation settings.");
  const { departments, app_users: account, ...employee } = data;
  return {
    profile: {
      ...employee,
      fullName: account.full_name,
      department: departments ? { id: departments.id, name: departments.name, archivedAt: departments.archived_at } : null,
    },
    org,
    fees: await feeTermsForMerge(service, employeeId, orgDate(today, org.reporting_tz || "UTC")),
  };
}

/** Merge values for an offer, loaded for the employee (used by the editor preview too). */
export async function offerValuesFor(service: Db, employeeId: string, today = new Date()) {
  const ctx = await loadContext(service, employeeId, today);
  return ctx ? offerMergeValues(ctx.profile, ctx.org, today, ctx.fees) : null;
}

const isAnswered = (error: { code?: string; message?: string } | null) =>
  !!error && error.code === "P0001" && /already been answered/i.test(error.message ?? "");

export type CreateResult = ActionResult & { offerId?: string };

export async function createOfferDraftWith(
  deps: OfferDeps,
  actor: Actor,
  employeeId: string,
  templateId?: string,
  today = new Date(),
  agreementType: AgreementType = "offer_letter",
  parentId?: string,
): Promise<CreateResult> {
  const { user, service } = deps;
  const ctx = await loadContext(service, employeeId, today);
  if (!ctx) return { ok: false, error: "That employee doesn't exist." };

  const q = user.from("offer_letter_templates").select("name, body_md, agreement_type");
  const { data: tpl, error: tplError } = await (
    templateId ? q.eq("id", templateId) : q.eq("is_default", true).eq("agreement_type", agreementType)
  ).maybeSingle();
  if (tplError) {
    console.error("Could not load the offer template:", tplError);
    return { ok: false, error: GENERIC_ERROR };
  }
  if (!tpl) return { ok: false, error: "There's no offer template to start from. Add one in Settings." };

  const body = mergeDraftBody(tpl.body_md, offerMergeValues(ctx.profile, ctx.org, today, ctx.fees));
  if (body.length > MAX_OFFER_CHARS) return { ok: false, error: TOO_LONG };

  const { data: offer, error } = await user
    .from("offer_letters")
    .insert({
      employee_id: employeeId,
      status: "draft",
      created_by: actor.id,
      agreement_type: tpl.agreement_type,
      title: tpl.agreement_type === "offer_letter" ? null : tpl.name.slice(0, 120),
      parent_id: parentId ?? null,
    })
    .select("id")
    .single();
  if (error || !offer) {
    console.error("Could not create the offer:", error);
    return { ok: false, error: GENERIC_ERROR };
  }
  const { error: dError } = await user
    .from("offer_letter_drafts")
    .insert({ offer_id: offer.id, body_md: body, updated_by: actor.id });
  if (dError) {
    console.error("Could not save the offer draft:", dError);
    await service.from("offer_letters").delete().eq("id", offer.id);
    return { ok: false, error: GENERIC_ERROR };
  }
  return { ok: true, offerId: offer.id };
}

export async function saveOfferDraftWith(
  deps: Pick<OfferDeps, "user">,
  offerId: string,
  bodyMd: string,
  actorId?: string,
): Promise<ActionResult> {
  if (typeof bodyMd !== "string" || bodyMd.trim().length < 1) return { ok: false, error: "Write the offer before saving." };
  if (bodyMd.length > MAX_OFFER_CHARS) return { ok: false, error: TOO_LONG };
  const { user } = deps;
  const { data: offer, error } = await user.from("offer_letters").select("status").eq("id", offerId).maybeSingle();
  if (error) return { ok: false, error: GENERIC_ERROR };
  if (!offer) return { ok: false, error: "That offer no longer exists." };
  if (offer.status === "accepted" || offer.status === "declined") return { ok: false, error: ANSWERED };

  const { error: uError } = await user
    .from("offer_letter_drafts")
    .upsert({ offer_id: offerId, body_md: bodyMd, ...(actorId ? { updated_by: actorId } : {}) }, { onConflict: "offer_id" });
  if (uError) {
    console.error("Could not save the offer draft:", uError);
    return { ok: false, error: GENERIC_ERROR };
  }
  return { ok: true };
}

export type IssueResult = ActionResult & {
  delivery?: { emailed: boolean; reason?: "not_configured" | "failed" | "no_address"; link?: string };
};

type StoredPdf = {
  documentId: string;
  documentVersionId: string;
  path: string;
  newDocument: boolean;
  previousVersionId: string | null;
};

/** Undoes a stored PDF as far as the rules allow (service role), after a later step failed. */
async function discardStoredPdf(service: Db, stored: StoredPdf): Promise<void> {
  try {
    if (stored.newDocument) {
      await service.from("employee_documents").update({ current_version_id: null }).eq("id", stored.documentId);
    } else if (stored.previousVersionId) {
      await service.from("employee_documents").update({ current_version_id: stored.previousVersionId }).eq("id", stored.documentId);
    }
    await service.from("employee_document_versions").delete().eq("id", stored.documentVersionId);
    if (stored.newDocument) await service.from("employee_documents").delete().eq("id", stored.documentId);
    const { error } = await service.storage.from(DOCUMENT_BUCKET).remove([stored.path]);
    if (error) console.error("Could not remove the offer PDF:", error);
  } catch (e) {
    console.error("Could not clean up after a failed issue:", e);
  }
}

/** The legal-entity details as they stood when the agreement was issued. Contains no banking details. */
function entitySnapshot(org: OrgSettingsRow) {
  return {
    trading_name: org.org_name,
    legal_name: org.legal_name,
    abn: org.abn,
    acn: org.acn,
    registered_address: org.company_address,
    registered_country: org.registered_country,
    gst_status: org.gst_status,
    signatory_name: org.signatory_name,
    signatory_title: org.signatory_title,
    billing_email: org.billing_email,
  };
}

async function employeeEmail(service: Db, employeeId: string): Promise<string | null> {
  const { data, error } = await service.auth.admin.getUserById(employeeId);
  if (error) {
    console.error("Could not load the employee's email", error.code ?? error.status);
    return null;
  }
  return data.user?.email ?? null;
}

/**
 * Renders the draft, stores the PDF as a new version of the offer's document, records the offer
 * version and marks the offer issued, then emails it. Admin only: the caller has been verified.
 */
export async function issueOfferWith(deps: OfferDeps, actor: Actor, offerId: string, today = new Date()): Promise<IssueResult> {
  const { user, service } = deps;

  const { data: offer, error: oError } = await user
    .from("offer_letters")
    .select("id, employee_id, status, agreement_type, title")
    .eq("id", offerId)
    .maybeSingle();
  if (oError) return { ok: false, error: GENERIC_ERROR };
  if (!offer) return { ok: false, error: "That offer no longer exists." };
  if (offer.status === "accepted" || offer.status === "declined") return { ok: false, error: ANSWERED };

  // Contractor agreements name the legal entity, so its details must be complete first. Preview stays allowed.
  if (offer.agreement_type !== "offer_letter") {
    const { data: blockers, error: bError } = await service.rpc("entity_issue_blockers");
    if (bError) return { ok: false, error: GENERIC_ERROR };
    if (blockers?.length) return { ok: false, error: `Complete Legal entity & billing before issuing: ${blockers.join(", ")}` };
  }

  const { data: account, error: aError } = await service
    .from("app_users")
    .select("status")
    .eq("id", offer.employee_id)
    .maybeSingle();
  if (aError) return { ok: false, error: GENERIC_ERROR };
  if (!account) return { ok: false, error: "That employee doesn't exist." };
  if (!["invited", "onboarding", "active"].includes(account.status)) return { ok: false, error: NOT_ISSUABLE };

  const { data: draft, error: dError } = await user.from("offer_letter_drafts").select("body_md").eq("offer_id", offerId).maybeSingle();
  if (dError) return { ok: false, error: GENERIC_ERROR };
  if (!draft) return { ok: false, error: "There's no draft to issue." };

  const ctx = await loadContext(service, offer.employee_id, today);
  if (!ctx) return { ok: false, error: "That employee doesn't exist." };
  const isOffer = offer.agreement_type === "offer_letter";
  const docTitle = (offer.title ?? AGREEMENT_TYPE_LABELS[offer.agreement_type]).slice(0, 120);

  const { data: versions, error: vError } = await user
    .from("offer_letter_versions")
    .select("version_no, document_version_id")
    .eq("offer_id", offerId)
    .order("version_no", { ascending: false });
  if (vError) return { ok: false, error: GENERIC_ERROR };
  const nextNo = (versions[0]?.version_no ?? 0) + 1;

  let documentId: string | undefined;
  let previousVersionId: string | null = null;
  if (versions[0]) {
    const { data: prev } = await service
      .from("employee_document_versions")
      .select("id, document_id")
      .eq("id", versions[0].document_version_id)
      .maybeSingle();
    documentId = prev?.document_id;
    previousVersionId = prev?.id ?? null;
  }

  const body = renderOfferBody(draft.body_md, offerMergeValues(ctx.profile, ctx.org, today, ctx.fees)).text;
  let pdf: Buffer;
  try {
    pdf = await renderOfferPdf(body, {
      orgName: ctx.org.legal_name?.trim() || ctx.org.org_name,
      details: companyDetailsLines(ctx.org),
      accent: ctx.org.brand_accent,
      logoDataUrl: await getLogoDataUrlWith(service).catch(() => null),
    });
  } catch (e) {
    console.error("Could not render the offer PDF:", e);
    return { ok: false, error: "The offer PDF couldn't be created. Please try again." };
  }

  // 1. Store the PDF through the document service.
  const prep = await prepareUpload(service, actor, {
    kind: "document",
    employeeId: offer.employee_id,
    documentId,
    type: isOffer ? "offer_letter" : offer.agreement_type === "nda" ? "nda" : "contractor_agreement",
    title: docTitle,
    mimeType: "application/pdf",
    sizeBytes: pdf.length,
    fileName: `${isOffer ? "offer-letter" : docTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "agreement"}.pdf`,
  });
  if (!prep.ok || !prep.path || !prep.token || !prep.pendingId) return { ok: false, error: prep.ok ? GENERIC_ERROR : prep.error };
  const { error: upError } = await service.storage
    .from(DOCUMENT_BUCKET)
    .uploadToSignedUrl(prep.path, prep.token, pdf, { contentType: "application/pdf" });
  if (upError) {
    console.error("Could not upload the offer PDF:", upError);
    return { ok: false, error: GENERIC_ERROR };
  }
  const fin = await finalizeUpload(service, actor, prep.pendingId, Date.now(), { deferPointer: true });
  if (!fin.ok || !fin.documentId || !fin.versionId) {
    await service.storage.from(DOCUMENT_BUCKET).remove([prep.path]);
    return { ok: false, error: fin.ok ? GENERIC_ERROR : fin.error };
  }
  const stored: StoredPdf = {
    documentId: fin.documentId,
    documentVersionId: fin.versionId,
    path: prep.path,
    newDocument: !documentId,
    previousVersionId,
  };

  // 2. Record the offer version.
  const { data: version, error: insError } = await user
    .from("offer_letter_versions")
    .insert({
      offer_id: offerId,
      version_no: nextNo,
      body_md: body,
      document_version_id: stored.documentVersionId,
      issued_by: actor.id,
      checksum: createHash("sha256").update(pdf).digest("hex"),
      entity_snapshot: entitySnapshot(ctx.org),
    })
    .select("id")
    .single();
  if (insError || !version) {
    console.error("Could not record the offer version:", insError);
    await discardStoredPdf(service, stored);
    return { ok: false, error: insError?.code === "23505" ? "Someone else just issued this offer. Reload and try again." : GENERIC_ERROR };
  }

  // 3. Now that the offer version exists, move the document to the new PDF and show it to the employee.
  const { error: ptrError } = await service
    .from("employee_documents")
    .update({ current_version_id: stored.documentVersionId, visible_to_employee: true })
    .eq("id", stored.documentId);
  if (ptrError) {
    console.error("Could not publish the offer document:", ptrError);
    await service.from("offer_letter_versions").delete().eq("id", version.id);
    await discardStoredPdf(service, stored);
    return { ok: false, error: GENERIC_ERROR };
  }

  // 4. Point the offer at it. The database refuses this once the offer has been answered.
  const { data: updated, error: upError2 } = await user
    .from("offer_letters")
    .update({ status: "issued", current_version_id: version.id })
    .eq("id", offerId)
    .select("id");
  if (upError2 || !updated?.length) {
    if (upError2 && !isAnswered(upError2)) console.error("Could not issue the offer:", upError2);
    await service.from("offer_letter_versions").delete().eq("id", version.id);
    await discardStoredPdf(service, stored);
    return { ok: false, error: isAnswered(upError2) ? ANSWERED : GENERIC_ERROR };
  }

  // Archive to the restricted agreements folder when it is set up (never blocks issuing).
  await enqueueDocumentSync(stored.documentVersionId, "agreements", {
    docref: `${AGREEMENT_TYPE_LABELS[offer.agreement_type]} v${nextNo}`,
    period: today.toISOString().slice(0, 7),
    agreementType: AGREEMENT_TYPE_LABELS[offer.agreement_type],
  });

  // 5. Tell them in the app (the link and the PDF go in the email).
  await notifyUser(offer.employee_id, {
    kind: "agreement_issued",
    title: isOffer ? "Offer letter issued" : "Agreement issued",
    link: "/agreements",
    dedupeKey: `agreement:${version.id}:issued`,
  }).catch((e) => console.error("Could not notify about the issued agreement:", e));

  // 6. Email it.
  const link = `${deps.origin.replace(/\/+$/, "")}/agreements`;
  const to = await employeeEmail(service, offer.employee_id);
  if (!to) return { ok: true, delivery: { emailed: false, reason: "no_address", link } };
  const mail = isOffer
    ? await renderEmail("offer_letter_issued", {
        employee_name: ctx.profile.fullName,
        org_name: ctx.org.org_name,
        job_title: ctx.profile.job_title,
        offer_link: link,
      })
    : await renderEmail("agreement_issued", {
        employee_name: ctx.profile.fullName,
        org_name: ctx.org.org_name,
        title: docTitle,
        agreement_link: link,
      });
  const sent = await sendEmail({
    to,
    ...mail,
    attachments: [{ filename: `${docTitle} - ${ctx.profile.fullName.replace(/[\\/:*?"<>|\r\n]+/g, " ").trim()}.pdf`, content: pdf }],
  });
  if (sent.sent) return { ok: true, delivery: { emailed: true } };
  return { ok: true, delivery: { emailed: false, reason: sent.reason, link } };
}

/** The employee's answer, recorded by the database function. Its P0001 messages are shown as they are. */
export async function respondToOfferWith(client: Db, offerId: string, versionId: string, accept: boolean): Promise<ActionResult> {
  const { error } = await client.rpc("respond_to_offer", { p_offer_id: offerId, p_version_id: versionId, p_accept: accept });
  if (!error) return { ok: true };
  if (error.code === "P0001") return { ok: false, error: error.message };
  if (error.code !== "42501") console.error("Could not record the offer response:", error);
  return { ok: false, error: error.code === "42501" ? "You can't respond to this offer." : GENERIC_ERROR };
}

/**
 * Links an uploaded signed copy (a `signed_agreement` document version, already stored through the
 * documents prepare/finalize flow) to the agreement. The database allows the owner or an admin, and
 * only while the agreement is issued or accepted. The copy never changes what was agreed.
 */
export async function attachSignedCopyWith(client: Db, offerId: string, documentVersionId: string): Promise<ActionResult> {
  const { error } = await client.rpc("attach_signed_copy", { p_offer_id: offerId, p_version_id: documentVersionId });
  if (!error) {
    const { data: o } = await client.from("offer_letters").select("agreement_type").eq("id", offerId).maybeSingle();
    const label = o ? AGREEMENT_TYPE_LABELS[o.agreement_type] : "Agreement";
    await enqueueDocumentSync(documentVersionId, "agreements", {
      docref: `${label} signed`,
      period: new Date().toISOString().slice(0, 7),
      agreementType: label,
    });
    return { ok: true };
  }
  if (error.code === "P0001" || error.code === "22023") return { ok: false, error: error.message };
  if (error.code !== "42501") console.error("Could not attach the signed copy:", error);
  return { ok: false, error: error.code === "42501" ? "You can't add a signed copy to this agreement." : GENERIC_ERROR };
}

// --- Sign to accept ----------------------------------------------------------------------------

export type SignDeps = { user: Db; service: Db; ip: string | null; userAgent: string | null };

/**
 * Records the typed name and drawn signature and accepts the offer in one database call (the name and
 * ownership checks live in SQL), then makes the signed PDF. If making the PDF fails the acceptance
 * stands; an admin or the cron sweep can regenerate the copy from the stored signature.
 */
export async function signAndAcceptWith(
  deps: SignDeps,
  actor: Actor,
  offerId: string,
  versionId: string,
  typedName: string,
  signatureDataUrl: string,
): Promise<ActionResult & { signatureId?: string; copyMade?: boolean }> {
  const png = parseSignatureDataUrl(signatureDataUrl);
  if (!png) return { ok: false, error: SIGNATURE_ERROR };
  const name = typeof typedName === "string" ? typedName.trim() : "";
  if (name.length < 2 || name.length > 120) return { ok: false, error: "Type your full legal name exactly as shown" };

  const { data: id, error } = await deps.user.rpc("sign_offer", {
    p_offer: offerId,
    p_version: versionId,
    p_typed_name: name,
    p_signature_png: png,
    p_ip: deps.ip ?? "",
    p_user_agent: deps.userAgent ?? "",
  });
  if (error || !id) {
    if (error && (error.code === "P0001" || error.code === "22023")) return { ok: false, error: error.message };
    if (error?.code !== "42501") console.error("Could not record the signature:", error?.code);
    return { ok: false, error: error?.code === "42501" ? "You can't respond to this offer." : GENERIC_ERROR };
  }
  const made = await generateSignedCopyWith(deps.service, actor, id).catch((e) => {
    console.error("Could not make the signed copy:", e instanceof Error ? e.message : e);
    return { ok: false as const, error: GENERIC_ERROR };
  });
  return { ok: true, signatureId: id, copyMade: made.ok };
}

/**
 * Renders the version's text with its Execution section, files it as the employee's signed agreement,
 * links it to the offer and signature, and queues it for Drive. Safe to call again: it does nothing
 * once a signed copy is linked. Service client; the caller has been verified.
 */
export async function generateSignedCopyWith(service: Db, actor: Actor, signatureId: string, now = new Date()): Promise<ActionResult> {
  const { data: sig, error: sError } = await service
    .from("offer_signatures")
    .select("id, offer_id, version_id, typed_name, signature_png, signed_at, ip, original_checksum, signed_document_version_id")
    .eq("id", signatureId)
    .maybeSingle();
  if (sError) return { ok: false, error: GENERIC_ERROR };
  if (!sig) return { ok: false, error: "That signature no longer exists." };
  if (sig.signed_document_version_id) return { ok: true };

  const { data: offer } = await service.from("offer_letters").select("employee_id, agreement_type, title").eq("id", sig.offer_id).maybeSingle();
  const { data: version } = await service.from("offer_letter_versions").select("version_no, body_md").eq("id", sig.version_id).maybeSingle();
  if (!offer || !version) return { ok: false, error: GENERIC_ERROR };
  const ctx = await loadContext(service, offer.employee_id, now);
  if (!ctx) return { ok: false, error: "That employee doesn't exist." };

  const docTitle = (offer.title ?? AGREEMENT_TYPE_LABELS[offer.agreement_type]).slice(0, 100);
  const reference = ctx.profile.agreement_reference?.trim() || sig.offer_id.slice(0, 8).toUpperCase();
  const pdf = await renderOfferPdf(
    version.body_md,
    {
      orgName: ctx.org.legal_name?.trim() || ctx.org.org_name,
      details: companyDetailsLines(ctx.org),
      accent: ctx.org.brand_accent,
      logoDataUrl: await getLogoDataUrlWith(service).catch(() => null),
    },
    {
      reference,
      execution: {
        typedName: sig.typed_name,
        signaturePng: sig.signature_png,
        signedAt: sig.signed_at,
        ip: sig.ip,
        reference,
        versionNo: version.version_no,
        checksum: sig.original_checksum,
      },
    },
  );

  const prep = await prepareUpload(service, actor, {
    kind: "document",
    employeeId: offer.employee_id,
    type: "signed_agreement",
    title: `Signed ${docTitle}`,
    mimeType: "application/pdf",
    sizeBytes: pdf.length,
    fileName: "signed-agreement.pdf",
  });
  if (!prep.ok || !prep.path || !prep.token || !prep.pendingId) return { ok: false, error: prep.ok ? GENERIC_ERROR : prep.error };
  const { error: upError } = await service.storage.from(DOCUMENT_BUCKET).uploadToSignedUrl(prep.path, prep.token, pdf, { contentType: "application/pdf" });
  if (upError) {
    console.error("Could not upload the signed copy:", upError);
    return { ok: false, error: GENERIC_ERROR };
  }
  const fin = await finalizeUpload(service, actor, prep.pendingId, Date.now());
  if (!fin.ok || !fin.versionId) {
    await service.storage.from(DOCUMENT_BUCKET).remove([prep.path]);
    return { ok: false, error: fin.ok ? GENERIC_ERROR : fin.error };
  }

  const { error: linkError } = await service.rpc("link_signed_document", { p_signature: sig.id, p_version: fin.versionId });
  if (linkError) {
    console.error("Could not link the signed copy:", linkError.code);
    return { ok: false, error: GENERIC_ERROR };
  }
  const label = AGREEMENT_TYPE_LABELS[offer.agreement_type];
  await enqueueDocumentSync(fin.versionId, "agreements", {
    docref: `${label} signed`,
    period: now.toISOString().slice(0, 7),
    agreementType: label,
  });
  return { ok: true };
}

/** Cron retry: signatures whose copy was never made (older than two minutes, so a live attempt isn't raced). */
export async function retrySignedCopiesWith(service: Db, limit = 5, now = new Date()): Promise<number> {
  const { data } = await service
    .from("offer_signatures")
    .select("id, signer_id")
    .is("signed_document_version_id", null)
    .lt("signed_at", new Date(now.getTime() - 2 * 60_000).toISOString())
    .order("signed_at")
    .limit(limit);
  let made = 0;
  for (const row of data ?? []) {
    const { data: u } = await service.from("app_users").select("role, status").eq("id", row.signer_id).maybeSingle();
    if (!u) continue;
    const res = await generateSignedCopyWith(service, { id: row.signer_id, role: u.role, status: u.status }, row.id).catch(() => null);
    if (res?.ok) made++;
  }
  return made;
}

// --- Templates (Settings) ---------------------------------------------------------------------

function unknownFieldMessage(bodyMd: string): string | null {
  const { unknownFields } = renderMergeFields(bodyMd, Object.fromEntries(OFFER_MERGE_FIELDS.map((f) => [f, ""])), (s) => s);
  if (unknownFields.length === 0) return null;
  return `Unknown field {{${unknownFields[0]}}}. Available: ${OFFER_MERGE_FIELDS.map((f) => `{{${f}}}`).join(", ")}`;
}

export async function saveOfferTemplateWith(
  db: Db,
  id: string | null,
  name: string,
  bodyMd: string,
  agreementType: AgreementType = "offer_letter",
): Promise<ActionResult> {
  const n = typeof name === "string" ? name.trim() : "";
  if (n.length < 1 || n.length > 120) return { ok: false, error: "Name must be 1 to 120 characters." };
  if (typeof bodyMd !== "string" || bodyMd.trim().length < 1 || bodyMd.length > MAX_OFFER_CHARS) {
    return { ok: false, error: "Body must be 1 to 20,000 characters." };
  }
  const unknown = unknownFieldMessage(bodyMd);
  if (unknown) return { ok: false, error: unknown };

  if (id === null) {
    const { error } = await db.from("offer_letter_templates").insert({ name: n, body_md: bodyMd, agreement_type: agreementType });
    if (error) return templateError(error);
    return { ok: true };
  }
  const { data, error } = await db.from("offer_letter_templates").update({ name: n, body_md: bodyMd }).eq("id", id).select("id");
  if (error) return templateError(error);
  if (!data?.length) return { ok: false, error: "That template no longer exists." };
  return { ok: true };
}

function templateError(error: { code?: string }): ActionResult {
  if (error.code === "23505") return { ok: false, error: "A template with that name already exists." };
  console.error("Could not save the offer template:", error);
  return { ok: false, error: GENERIC_ERROR };
}

/** Makes one template the default for its agreement type. Only one may be, so the old default is cleared first and put back on failure. */
export async function setDefaultOfferTemplateWith(db: Db, id: string): Promise<ActionResult> {
  const { data: target, error: tError } = await db.from("offer_letter_templates").select("id, agreement_type").eq("id", id).maybeSingle();
  if (tError) return { ok: false, error: GENERIC_ERROR };
  if (!target) return { ok: false, error: "That template no longer exists." };

  const { data: current } = await db
    .from("offer_letter_templates")
    .select("id")
    .eq("is_default", true)
    .eq("agreement_type", target.agreement_type);
  const previous = (current ?? []).map((t) => t.id).filter((x) => x !== id);
  if (previous.length) {
    const { error } = await db.from("offer_letter_templates").update({ is_default: false }).in("id", previous);
    if (error) return { ok: false, error: GENERIC_ERROR };
  }
  const { error } = await db.from("offer_letter_templates").update({ is_default: true }).eq("id", id);
  if (error) {
    console.error("Could not set the default offer template:", error);
    if (previous.length) await db.from("offer_letter_templates").update({ is_default: true }).in("id", previous);
    return { ok: false, error: GENERIC_ERROR };
  }
  return { ok: true };
}

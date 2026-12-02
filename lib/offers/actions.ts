"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { clientIpFrom } from "@/lib/auth/client-ip";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { getCurrentAppUser, requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { requireEnv } from "@/lib/supabase/env";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import type { OfferBlock } from "./markdown";
import { renderOfferPdf } from "./pdf";
import { companyDetailsLines, renderOfferBody } from "./merge-values";
import { AGREEMENT_TYPE_LABELS, type AgreementType } from "./types";
import { activeAdminIds, notifyEach } from "@/lib/notifications/events";
import {
  attachSignedCopyWith,
  createOfferDraftWith,
  generateSignedCopyWith,
  GENERIC_ERROR,
  issueOfferWith,
  offerValuesFor,
  previewOfferBody,
  respondToOfferWith,
  saveOfferDraftWith,
  saveOfferTemplateWith,
  setDefaultOfferTemplateWith,
  signAndAcceptWith,
} from "./service";
import { getLogoDataUrl } from "@/lib/settings/logo";

const uuid = z.uuid();

function staffOrigin(): string {
  return requireEnv("NEXT_PUBLIC_STAFF_ORIGIN", process.env.NEXT_PUBLIC_STAFF_ORIGIN);
}

async function adminDeps() {
  const admin = await requireAdmin();
  return {
    admin,
    actor: { id: admin.id, role: admin.role, status: admin.status } as const,
    deps: { user: await createServerSupabase(), service: createAdminSupabase(), origin: staffOrigin() },
  };
}

export async function createOfferDraft(
  employeeId: string,
  templateId?: string,
  agreementType: AgreementType = "offer_letter",
  parentId?: string,
): Promise<ActionResult & { offerId?: string }> {
  const { actor, deps } = await adminDeps();
  if (
    !uuid.safeParse(employeeId).success ||
    (templateId !== undefined && !uuid.safeParse(templateId).success) ||
    !(agreementType in AGREEMENT_TYPE_LABELS) ||
    (parentId !== undefined && !uuid.safeParse(parentId).success)
  ) {
    return { ok: false, error: GENERIC_ERROR };
  }
  const res = await createOfferDraftWith(deps, actor, employeeId, templateId, new Date(), agreementType, parentId);
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Delete an offer or agreement that was never issued. Issued ones are kept as records. */
export async function deleteOfferDraft(offerId: string): Promise<ActionResult> {
  const { deps } = await adminDeps();
  if (!uuid.safeParse(offerId).success) return { ok: false, error: GENERIC_ERROR };
  const db = deps.service;
  const { data: offer } = await db.from("offer_letters").select("status, current_version_id").eq("id", offerId).maybeSingle();
  if (!offer || offer.status !== "draft" || offer.current_version_id) {
    return { ok: false, error: "Only drafts that were never issued can be deleted." };
  }
  const { error: draftError } = await db.from("offer_letter_drafts").delete().eq("offer_id", offerId);
  const { error } = draftError ? { error: draftError } : await db.from("offer_letters").delete().eq("id", offerId).eq("status", "draft");
  if (error) {
    return error.code === "23503"
      ? { ok: false, error: "This draft is linked to fee terms or another agreement, so it can't be deleted." }
      : { ok: false, error: GENERIC_ERROR };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function saveOfferDraft(offerId: string, bodyMd: string): Promise<ActionResult> {
  const { actor, deps } = await adminDeps();
  if (!uuid.safeParse(offerId).success || typeof bodyMd !== "string") return { ok: false, error: GENERIC_ERROR };
  return saveOfferDraftWith(deps, offerId, bodyMd, actor.id);
}

/** Parses the text for the live preview. With an offer id, merge fields show that employee's values. */
export async function previewOffer(
  bodyMd: string,
  offerId?: string,
): Promise<{ blocks: OfferBlock[]; unknownFields: string[] }> {
  const { deps } = await adminDeps();
  if (typeof bodyMd !== "string") return { blocks: [], unknownFields: [] };
  let values: Record<string, string> | undefined;
  if (offerId && uuid.safeParse(offerId).success) {
    const { data } = await deps.user.from("offer_letters").select("employee_id").eq("id", offerId).maybeSingle();
    if (data) values = (await offerValuesFor(deps.service, data.employee_id)) ?? undefined;
  }
  return previewOfferBody(bodyMd.slice(0, 20000), values);
}

/** A PDF of the unsaved text, as base64, for "Preview PDF". Nothing is stored. */
export async function previewOfferPdf(bodyMd: string, offerId: string): Promise<ActionResult & { pdfBase64?: string }> {
  const { deps } = await adminDeps();
  if (typeof bodyMd !== "string" || bodyMd.length > 20000 || !uuid.safeParse(offerId).success) {
    return { ok: false, error: GENERIC_ERROR };
  }
  const { data: offer } = await deps.user.from("offer_letters").select("employee_id").eq("id", offerId).maybeSingle();
  if (!offer) return { ok: false, error: "That offer no longer exists." };
  const { data: org } = await deps.service.from("org_settings").select("*").eq("id", true).single();
  const values = await offerValuesFor(deps.service, offer.employee_id);
  if (!org || !values) return { ok: false, error: GENERIC_ERROR };
  const { text } = renderOfferBody(bodyMd, values);
  try {
    const pdf = await renderOfferPdf(text, {
      orgName: org.legal_name?.trim() || org.org_name,
      details: companyDetailsLines(org),
      accent: org.brand_accent,
      logoDataUrl: await getLogoDataUrl(),
    });
    return { ok: true, pdfBase64: pdf.toString("base64") };
  } catch (e) {
    console.error("Could not render the preview PDF:", e);
    return { ok: false, error: "The preview couldn't be created. Please try again." };
  }
}

export async function issueOffer(
  offerId: string,
): Promise<ActionResult & { delivery?: { emailed: boolean; reason?: "not_configured" | "failed" | "no_address"; link?: string } }> {
  const { actor, deps } = await adminDeps();
  if (!uuid.safeParse(offerId).success) return { ok: false, error: GENERIC_ERROR };
  const res = await issueOfferWith(deps, actor, offerId);
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

export async function respondToOffer(offerId: string, versionId: string, accept: boolean): Promise<ActionResult> {
  const me = await requireEmployee();
  if (!uuid.safeParse(offerId).success || !uuid.safeParse(versionId).success || typeof accept !== "boolean") {
    return { ok: false, error: GENERIC_ERROR };
  }
  const res = await respondToOfferWith(await createServerSupabase(), offerId, versionId, accept);
  if (res.ok) {
    await notifyEach(await activeAdminIds(), {
      kind: `agreement_${accept ? "accepted" : "declined"}`,
      title: accept ? "Agreement accepted" : "Agreement declined",
      link: `/employees/${me.id}?tab=offers`,
      dedupeKey: `agreement:${versionId}:${accept ? "accepted" : "declined"}`,
    });
  }
  revalidatePath("/", "layout");
  return res;
}

/** Sign to accept: the typed name and drawn signature are the employee's electronic signature. */
export async function signAndAcceptOffer(offerId: string, versionId: string, typedName: string, signatureDataUrl: string): Promise<ActionResult> {
  const me = await requireEmployee();
  if (!uuid.safeParse(offerId).success || !uuid.safeParse(versionId).success || typeof typedName !== "string" || typeof signatureDataUrl !== "string") {
    return { ok: false, error: GENERIC_ERROR };
  }
  const h = await headers();
  const ip = clientIpFrom(h);
  const res = await signAndAcceptWith(
    { user: await createServerSupabase(), service: createAdminSupabase(), ip: ip === "unknown" ? null : ip, userAgent: h.get("user-agent") },
    { id: me.id, role: me.role, status: me.status },
    offerId,
    versionId,
    typedName,
    signatureDataUrl,
  );
  if (res.ok) {
    await notifyEach(await activeAdminIds(), {
      kind: "agreement_accepted",
      title: "Agreement accepted",
      link: `/employees/${me.id}?tab=offers`,
      dedupeKey: `agreement:${versionId}:accepted`,
    });
  }
  revalidatePath("/", "layout");
  return res.ok ? { ok: true } : res;
}

/** Admin retry: makes the signed PDF from the stored signature when it was never created. */
export async function generateSignedCopy(signatureId: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!uuid.safeParse(signatureId).success) return { ok: false, error: GENERIC_ERROR };
  try {
    const res = await generateSignedCopyWith(createAdminSupabase(), { id: admin.id, role: admin.role, status: admin.status }, signatureId);
    if (res.ok) revalidatePath("/", "layout");
    return res;
  } catch (e) {
    console.error("Could not make the signed copy:", e instanceof Error ? e.message : e);
    return { ok: false, error: GENERIC_ERROR };
  }
}

/** Links an already-uploaded signed copy (type signed_agreement) to the agreement. Owner or admin only. */
export async function uploadSignedCopy(offerId: string, documentVersionId: string): Promise<ActionResult> {
  const user = await getCurrentAppUser();
  if (!user) return { ok: false, error: GENERIC_ERROR };
  if (user.role === "admin") await requireAdmin();
  else await requireEmployee();
  if (!uuid.safeParse(offerId).success || !uuid.safeParse(documentVersionId).success) return { ok: false, error: GENERIC_ERROR };
  const supabase = await createServerSupabase();
  const res = await attachSignedCopyWith(supabase, offerId, documentVersionId);
  if (res.ok) {
    const { data } = await supabase.from("offer_letters").select("current_version_id, employee_id").eq("id", offerId).maybeSingle();
    await notifyEach(await activeAdminIds(), {
      kind: "agreement_signed_copy",
      title: "Signed copy uploaded",
      link: `/employees/${data?.employee_id ?? ""}?tab=offers`,
      dedupeKey: `agreement:${data?.current_version_id ?? offerId}:signed_copy:${documentVersionId}`,
    });
    revalidatePath("/", "layout");
  }
  return res;
}

export async function saveOfferTemplate(
  id: string | null,
  name: string,
  bodyMd: string,
  agreementType: AgreementType = "offer_letter",
): Promise<ActionResult> {
  const { deps } = await adminDeps();
  if ((id !== null && !uuid.safeParse(id).success) || !(agreementType in AGREEMENT_TYPE_LABELS)) return { ok: false, error: GENERIC_ERROR };
  const res = await saveOfferTemplateWith(deps.user, id, name, bodyMd, agreementType);
  if (res.ok) revalidatePath("/settings");
  return res;
}

export async function setDefaultOfferTemplate(id: string): Promise<ActionResult> {
  const { deps } = await adminDeps();
  if (!uuid.safeParse(id).success) return { ok: false, error: GENERIC_ERROR };
  const res = await setDefaultOfferTemplateWith(deps.user, id);
  if (res.ok) revalidatePath("/settings");
  return res;
}

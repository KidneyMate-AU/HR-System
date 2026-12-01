import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import type { Database } from "@/lib/database.types";
import { DOCUMENT_BUCKET, documentStoragePath } from "@/lib/documents/rules";
import { activeAdminIds, notifyEach } from "@/lib/notifications/events";
import { notifyUser } from "@/lib/notifications/notify";
import { enqueueDocumentSync } from "@/lib/drive/sync";
import type { Destination, FinanceMeta } from "@/lib/drive/finance-paths";
import { snapshotDetailsLines } from "@/lib/offers/merge-values";
import type { OfferBranding } from "@/lib/offers/pdf";
import { getLogoDataUrlWith } from "@/lib/settings/logo-service";
import { isSupportedTimeZone } from "@/lib/time/zones";
import { workDateFor } from "@/lib/time/work-date";
import { renderInvoicePdf, type FrozenInvoice } from "./invoice-pdf";
import { reimbursementSchema, type InvoiceReviewAction } from "./invoices";
import { sweepConfirmations } from "./payment-service";
import { renderStatementPdf } from "./statement-pdf";
import { MONTH_RE, monthBounds, type Statement } from "./statement";

type Db = SupabaseClient<Database>;
export const GENERIC = "Something went wrong. Please try again.";

/** The database's own messages for refusals (55000, 22023, 40001) are written for people; others are not. */
function failure(error: { code?: string; message?: string }, what: string): ActionResult {
  if (error.code && ["55000", "22023", "40001", "P0002"].includes(error.code)) return { ok: false, error: error.message ?? GENERIC };
  if (error.code === "42501") return { ok: false, error: "You can't do that." };
  console.error(`Could not ${what}:`, error.code ?? error);
  return { ok: false, error: GENERIC };
}

const origin = (key: "NEXT_PUBLIC_STAFF_ORIGIN" | "NEXT_PUBLIC_ADMIN_ORIGIN") => (process.env[key] ?? "").replace(/\/+$/, "");

// --- Contractor: prepare and submit -----------------------------------------------------------

const prepareInput = z.object({
  month: z.string().regex(MONTH_RE),
  kind: z.enum(["standard", "supplementary"]),
  reimbursements: z.array(reimbursementSchema).max(10),
  idempotencyKey: z.uuid(),
});

export type InvoicePreview = {
  id: string;
  currency: string;
  total: string;
  statementTotal: string;
  lines: Array<{ id: string; kind: string; description: string; hours: string | null; rate: string | null; amount: string }>;
};

/** Creates or replaces the caller's draft for the month, then reads it back (as the caller) for the preview. */
export async function prepareInvoiceWith(
  client: Db,
  input: z.input<typeof prepareInput>,
): Promise<ActionResult & { preview?: InvoicePreview }> {
  const p = prepareInput.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? GENERIC };
  const { start, end } = monthBounds(p.data.month);
  const { data: id, error } = await client.rpc("prepare_invoice", {
    p_period_start: start,
    p_period_end: end,
    p_kind: p.data.kind,
    p_reimbursements: p.data.reimbursements,
    p_idempotency: p.data.idempotencyKey,
  });
  if (error || !id) return failure(error ?? {}, "prepare the invoice");
  const { data, error: rError } = await client
    .from("invoices")
    .select("id, currency, total::text, statement_snapshot, invoice_lines(id, position, kind, description, hours::text, rate::text, amount::text)")
    .eq("id", id)
    .single();
  if (rError || !data) return failure(rError ?? {}, "read the invoice");
  return {
    ok: true,
    preview: {
      id: data.id,
      currency: data.currency,
      total: data.total as unknown as string,
      statementTotal: (data.statement_snapshot as unknown as Statement).total,
      lines: [...data.invoice_lines]
        .sort((a, b) => a.position - b.position)
        .map((l) => ({ id: l.id, kind: l.kind, description: l.description, hours: l.hours as string | null, rate: l.rate as string | null, amount: l.amount as unknown as string })),
    },
  };
}

const submitInput = z.object({
  invoiceId: z.uuid(),
  statementTotal: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
  external: z.object({ number: z.string().trim().min(1, "Enter your invoice number.").max(60), versionId: z.uuid() }).optional(),
});

/**
 * Submits the caller's draft (the database re-checks the hours and freezes it), links an attached
 * external invoice, renders the PDFs and tells the admins. A repeat returns the same number.
 */
export async function submitInvoiceWith(
  deps: { user: Db; service: Db },
  input: z.input<typeof submitInput>,
): Promise<ActionResult & { number?: string }> {
  const p = submitInput.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? GENERIC };
  const { user, service } = deps;
  const { data: me } = await user.auth.getUser();
  if (!me.user) return { ok: false, error: "You can't do that." };

  if (p.data.external) {
    const { data: v } = await service
      .from("employee_document_versions")
      .select("mime_type, employee_documents!employee_document_versions_document_id_fkey(employee_id, type)")
      .eq("id", p.data.external.versionId)
      .maybeSingle();
    const doc = v?.employee_documents;
    if (!v || !doc || doc.employee_id !== me.user.id || doc.type !== "invoice" || v.mime_type !== "application/pdf") {
      return { ok: false, error: "Attach your invoice as a PDF first." };
    }
  }

  const { data: number, error } = await user.rpc("submit_invoice", {
    p_invoice: p.data.invoiceId,
    p_statement_total: p.data.statementTotal as unknown as number, // decimal string passed verbatim
    p_external_number: p.data.external?.number ?? (undefined as unknown as string),
  });
  if (error || !number) return failure(error ?? {}, "submit the invoice");

  if (p.data.external) {
    const { error: lError } = await service
      .from("invoices")
      .update({ document_version_id: p.data.external.versionId })
      .eq("id", p.data.invoiceId)
      .eq("source", "external")
      .is("document_version_id", null);
    if (lError) console.error("Could not link the external invoice:", lError.code);
    else {
      const { data: inv } = await service.from("invoices").select("number, period_start").eq("id", p.data.invoiceId).single();
      if (inv) await enqueueDocumentSync(p.data.external.versionId, "invoices", { docref: inv.number ?? "", period: inv.period_start.slice(0, 7) }, { db: service });
    }
  }
  await generateInvoicePdfs(service, p.data.invoiceId);

  const admins = await activeAdminIds();
  const { data: org } = await service.from("org_settings").select("org_name").maybeSingle();
  await Promise.all(
    admins.map((id) =>
      notifyUser(id, {
        kind: "invoice_submitted",
        title: "Service invoice submitted",
        link: `/finance/invoices/${p.data.invoiceId}`,
        dedupeKey: `invoice:${p.data.invoiceId}:submitted`,
        email: {
          templateKey: "invoice_submitted",
          values: { org_name: org?.org_name ?? "", invoice_link: `${origin("NEXT_PUBLIC_ADMIN_ORIGIN")}/finance/invoices/${p.data.invoiceId}` },
        },
      }).catch((e) => console.error("Could not notify an admin about the invoice:", e)),
    ),
  );
  return { ok: true, number };
}

// --- PDFs ----------------------------------------------------------------------------------------

/**
 * Stores a PDF as a new document of the contractor and hands its version to `link`, which returns whether it
 * won the one-time link (a concurrent render may have). Visible to the contractor only once linked.
 */
export async function storeDocumentPdf(
  service: Db,
  employeeId: string,
  meta: { type: "invoice" | "service_statement" | "payment_confirmation"; title: string },
  pdf: Buffer,
  link: (versionId: string) => Promise<boolean>,
  sync?: { destination: Destination; meta: FinanceMeta },
): Promise<void> {
  const documentId = randomUUID();
  const path = documentStoragePath(employeeId, documentId, 1, "pdf");
  const { error: upError } = await service.storage.from(DOCUMENT_BUCKET).upload(path, pdf, { contentType: "application/pdf" });
  if (upError) throw new Error(`upload failed: ${upError.message}`);
  const undo = async (versionId?: string) => {
    if (versionId) await service.from("employee_document_versions").delete().eq("id", versionId);
    await service.from("employee_documents").delete().eq("id", documentId);
    await service.storage.from(DOCUMENT_BUCKET).remove([path]);
  };
  const { error: dError } = await service.from("employee_documents").insert({
    id: documentId, employee_id: employeeId, type: meta.type, title: meta.title.slice(0, 120), visible_to_employee: false, created_by: employeeId,
  });
  if (dError) {
    await undo();
    throw new Error(`document insert failed: ${dError.code}`);
  }
  const { data: version, error: vError } = await service
    .from("employee_document_versions")
    .insert({ document_id: documentId, version_no: 1, storage_path: path, mime_type: "application/pdf", size_bytes: pdf.length, uploaded_by: employeeId })
    .select("id")
    .single();
  if (vError || !version) {
    await undo();
    throw new Error(`version insert failed: ${vError?.code}`);
  }
  let won = false;
  try {
    won = await link(version.id);
  } catch (e) {
    await undo(version.id);
    throw e;
  }
  if (!won) return void (await undo(version.id));
  await service.from("employee_documents").update({ current_version_id: version.id, visible_to_employee: true }).eq("id", documentId);
  if (sync) await enqueueDocumentSync(version.id, sync.destination, sync.meta, { db: service }); // never throws
}

/** Stores an invoice PDF and links it to the invoice, only if the invoice has none yet. */
async function storePdf(
  service: Db,
  inv: { id: string; employee_id: string; number: string | null; period_start: string },
  column: "document_version_id" | "statement_document_version_id",
  meta: { type: "invoice" | "service_statement"; title: string },
  pdf: Buffer,
): Promise<void> {
  const destination = column === "document_version_id" ? "invoices" : "service_hours";
  const fin = { docref: inv.number ?? "", period: inv.period_start.slice(0, 7) };
  await storeDocumentPdf(service, inv.employee_id, meta, pdf, async (versionId) => {
    // The one allowed change to a submitted invoice: null to a value.
    const { data: linked, error } = await service
      .from("invoices")
      .update(column === "document_version_id" ? { document_version_id: versionId } : { statement_document_version_id: versionId })
      .eq("id", inv.id)
      .is(column, null)
      .select("id");
    if (error) throw new Error(`link failed: ${error.code}`);
    return !!linked?.length;
  }, { destination, meta: fin });
}

/**
 * Renders whatever PDFs a submitted invoice is missing, from its frozen snapshot (never recomputed).
 * Failures are logged and leave the link null, which shows "PDF pending" with a Regenerate action.
 */
export async function generateInvoicePdfs(service: Db, invoiceId: string): Promise<boolean> {
  try {
    const { data: row, error } = await service
      .from("invoices")
      .select(
        "id, employee_id, number, kind, source, status, period_start, period_end, due_date, currency, total::text, external_number, statement_snapshot, entity_snapshot, contractor_snapshot, document_version_id, statement_document_version_id, invoice_lines(position, kind, description, hours::text, rate::text, amount::text)",
      )
      .eq("id", invoiceId)
      .single();
    if (error || !row) throw new Error(`read failed: ${error?.code}`);
    if (row.status === "draft" || !row.number) return false;
    const needsInvoice = row.source === "generated" && !row.document_version_id;
    if (!needsInvoice && row.statement_document_version_id) return true;

    const { data: org } = await service.from("org_settings").select("brand_accent").eq("id", true).single();
    if (!org) throw new Error("no org settings");
    const ent = row.entity_snapshot as unknown as Parameters<typeof snapshotDetailsLines>[0];
    const branding: OfferBranding = {
      orgName: ent.legal_name?.trim() || ent.trading_name || "",
      details: snapshotDetailsLines(ent),
      accent: org.brand_accent,
      logoDataUrl: await getLogoDataUrlWith(service).catch(() => null),
    };
    const inv = {
      ...row,
      lines: [...row.invoice_lines].sort((a, b) => a.position - b.position),
    } as unknown as FrozenInvoice;
    const who = inv.contractor_snapshot.legal_name || inv.contractor_snapshot.full_name;

    if (needsInvoice) {
      await storePdf(service, row, "document_version_id", { type: "invoice", title: `Service Invoice ${row.number}` }, await renderInvoicePdf(inv, branding));
    }
    if (!row.statement_document_version_id) {
      const pdf = await renderStatementPdf(row.statement_snapshot as unknown as Statement, { contractor: who, invoiceNumber: row.number }, branding);
      await storePdf(service, row, "statement_document_version_id", { type: "service_statement", title: `Service-hours statement ${row.number}` }, pdf);
    }
    return true;
  } catch (e) {
    console.error("Could not create the invoice PDFs:", (e as Error).message);
    return false;
  }
}

// --- Admin review -------------------------------------------------------------------------------

const CONTRACTOR_NOTICE: Partial<Record<InvoiceReviewAction, { title: string; event: string }>> = {
  request_changes: { title: "Changes requested on your invoice", event: "changes_requested" },
  approve: { title: "Invoice approved for payment", event: "approved" },
  dispute_line: { title: "A line on your invoice was disputed", event: "disputed" },
};

const reviewInput = z.object({
  invoiceId: z.uuid(),
  action: z.enum(["start_review", "request_changes", "approve", "dispute_line", "cancel"]),
  note: z.string().max(1000).optional(),
  lineId: z.uuid().optional(),
});

export async function reviewInvoiceWith(
  deps: { user: Db; service: Db },
  input: z.input<typeof reviewInput>,
): Promise<ActionResult> {
  const p = reviewInput.safeParse(input);
  if (!p.success) return { ok: false, error: GENERIC };
  const { error } = await deps.user.rpc("review_invoice", {
    p_invoice: p.data.invoiceId,
    p_action: p.data.action,
    p_note: p.data.note ?? (undefined as unknown as string),
    p_line: p.data.lineId ?? (undefined as unknown as string),
  });
  if (error) return failure(error, "review the invoice");

  const notice = CONTRACTOR_NOTICE[p.data.action];
  if (notice) {
    const { data: inv } = await deps.service.from("invoices").select("employee_id, period_start").eq("id", p.data.invoiceId).single();
    const [{ data: org }, { data: account }] = await Promise.all([
      deps.service.from("org_settings").select("org_name").maybeSingle(),
      deps.service.from("app_users").select("full_name").eq("id", inv!.employee_id).maybeSingle(),
    ]);
    const link = `/payments?month=${inv!.period_start.slice(0, 7)}`;
    await notifyUser(inv!.employee_id, {
      kind: `invoice_${notice.event}`,
      title: notice.title,
      link,
      // A line can be disputed more than once; the other events happen once per invoice.
      dedupeKey: `invoice:${p.data.invoiceId}:${notice.event}${p.data.action === "dispute_line" ? `:${Date.now()}` : ""}`,
      email: {
        templateKey: "invoice_update",
        values: { employee_name: account?.full_name ?? "", org_name: org?.org_name ?? "", invoice_link: `${origin("NEXT_PUBLIC_STAFF_ORIGIN")}${link}` },
      },
    }).catch((e) => console.error("Could not notify the contractor about the invoice:", e));
  }
  return { ok: true };
}

const adjustmentInput = z.object({
  invoiceId: z.uuid(),
  amount: z.string().trim().regex(/^-?\d{1,12}(\.\d{1,2})?$/, "Use an amount with up to 2 decimals (negative to deduct)."),
  reason: z.string().trim().min(5, "Give a reason (5–500 characters).").max(500),
});

export async function recordAdjustmentWith(user: Db, input: z.input<typeof adjustmentInput>): Promise<ActionResult> {
  const p = adjustmentInput.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? GENERIC };
  const { error } = await user.rpc("record_invoice_adjustment", {
    p_invoice: p.data.invoiceId,
    p_amount: p.data.amount as unknown as number, // decimal string passed verbatim
    p_reason: p.data.reason,
  });
  return error ? failure(error, "record the adjustment") : { ok: true };
}

// --- Cron -----------------------------------------------------------------------------------------

/** Once per tick: retry missing PDFs; daily (deduped by date): overdue notices to admins and the request-open notice. */
export async function runInvoiceSweep(service: Db, now = new Date()) {
  const { data: org } = await service.from("org_settings").select("reporting_tz, invoice_request_opens_days_before").eq("id", true).single();
  const tz = org && isSupportedTimeZone(org.reporting_tz) ? org.reporting_tz : "Asia/Dhaka";
  const today = workDateFor(now, tz);

  const { data: pending, error: pError } = await service
    .from("invoices")
    .select("id")
    .not("status", "eq", "draft")
    .or("statement_document_version_id.is.null,and(source.eq.generated,document_version_id.is.null)")
    .limit(10);
  if (pError) throw new Error(`pending PDFs: ${pError.code}`);
  let pdfs = 0;
  for (const p of pending ?? []) if (await generateInvoicePdfs(service, p.id)) pdfs++;

  const confirmations = await sweepConfirmations(service);

  const { data: overdue, error: oError } = await service
    .from("invoices")
    .select("id")
    .lt("due_date", today)
    .not("status", "in", "(draft,paid,cancelled)");
  if (oError) throw new Error(`overdue invoices: ${oError.code}`);
  const admins = overdue?.length ? await activeAdminIds() : [];
  for (const o of overdue ?? []) {
    await notifyEach(admins, { kind: "invoice_overdue", title: "Invoice overdue", link: `/finance/invoices/${o.id}`, dedupeKey: `invoice:${o.id}:overdue:${today}` });
  }

  const month = today.slice(0, 7);
  const { end } = monthBounds(month);
  const opens = new Date(`${end}T00:00:00Z`);
  opens.setUTCDate(opens.getUTCDate() - (org?.invoice_request_opens_days_before ?? 0));
  let opened = 0;
  if (opens.toISOString().slice(0, 10) === today) {
    const { data: contractors } = await service
      .from("employees")
      .select("id, app_users!inner(status)")
      .eq("engagement_type", "contractor")
      .eq("app_users.status", "active");
    const ids = (contractors ?? []).map((c) => c.id);
    await notifyEach(ids, { kind: "payment_request_open", title: "Payment request open", link: "/payments", dedupeKey: `payment-open:${month}` });
    opened = ids.length;
  }
  return { pdfs, confirmations, overdue: overdue?.length ?? 0, opened };
}

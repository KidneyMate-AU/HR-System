import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import type { Database } from "@/lib/database.types";
import { activeAdminIds, notifyEach } from "@/lib/notifications/events";
import { notifyUser } from "@/lib/notifications/notify";
import { enqueueDocumentSync } from "@/lib/drive/sync";
import { snapshotDetailsLines } from "@/lib/offers/merge-values";
import type { OfferBranding } from "@/lib/offers/pdf";
import { getLogoDataUrlWith } from "@/lib/settings/logo-service";
import { renderConfirmationPdf, type ConfirmationData } from "./confirmation-pdf";
import { GENERIC, storeDocumentPdf } from "./invoice-service";
import { recordPaymentSchema, type RecordPaymentInput } from "./payments";

type Db = SupabaseClient<Database>;
const origin = (key: "NEXT_PUBLIC_STAFF_ORIGIN" | "NEXT_PUBLIC_ADMIN_ORIGIN") => (process.env[key] ?? "").replace(/\/+$/, "");

function failure(error: { code?: string; message?: string }, what: string): ActionResult {
  if (error.code && ["55000", "22023", "P0002"].includes(error.code)) return { ok: false, error: error.message ?? GENERIC };
  if (error.code === "42501") return { ok: false, error: "You can't do that." };
  console.error(`Could not ${what}:`, error.code ?? error);
  return { ok: false, error: GENERIC };
}

/** Renders the confirmation from the immutable payment and the invoice snapshot, and links it once. */
export async function generateConfirmationPdf(service: Db, paymentId: string): Promise<boolean> {
  try {
    const { data: p, error } = await service
      .from("payments")
      .select(
        "id, confirmation_no, paid_on, method, amount_sent::text, transaction_ref, recorded_at, confirmation_document_version_id, receipt_document_version_id, recorded_by, invoices!inner(id, employee_id, number, period_start, period_end, currency, entity_snapshot, contractor_snapshot)",
      )
      .eq("id", paymentId)
      .single();
    if (error || !p) throw new Error(`read failed: ${error?.code}`);
    if (p.confirmation_document_version_id) return true;
    const inv = p.invoices;
    const [{ data: due }, { data: after }, { data: admin }, { data: org }] = await Promise.all([
      service.rpc("invoice_amount_due", { p_invoice: inv.id }),
      service.rpc("payment_outstanding_after", { p_payment: p.id }),
      service.from("app_users").select("full_name").eq("id", p.recorded_by).maybeSingle(),
      service.from("org_settings").select("brand_accent").eq("id", true).single(),
    ]);
    if (!org || due == null || after == null) throw new Error("missing data");
    const c = inv.contractor_snapshot as unknown as { employee_code: string; full_name: string; legal_name: string | null; service_title: string | null };
    const data: ConfirmationData = {
      confirmation_no: p.confirmation_no,
      invoice_number: inv.number ?? "",
      period_start: inv.period_start,
      period_end: inv.period_end,
      currency: inv.currency,
      amount_due: Number(due).toFixed(2), // display of an SQL numeric(14,2); no arithmetic
      amount_sent: p.amount_sent as unknown as string,
      outstanding_after: Number(after).toFixed(2),
      paid_on: p.paid_on,
      method: p.method,
      transaction_ref: p.transaction_ref,
      receipt_ref: p.receipt_document_version_id?.slice(0, 8) ?? null,
      issued_on: p.recorded_at.slice(0, 10),
      authorised_by: admin?.full_name ?? "Administrator",
      contractor: { name: c.legal_name || c.full_name, code: c.employee_code, service_title: c.service_title },
      entity: inv.entity_snapshot as unknown as ConfirmationData["entity"],
    };
    const branding: OfferBranding = {
      orgName: data.entity.legal_name?.trim() || data.entity.trading_name || "",
      details: snapshotDetailsLines(data.entity),
      accent: org.brand_accent,
      logoDataUrl: await getLogoDataUrlWith(service).catch(() => null),
    };
    await storeDocumentPdf(service, inv.employee_id, { type: "payment_confirmation", title: `Payment Confirmation ${p.confirmation_no}` }, await renderConfirmationPdf(data, branding), async (versionId) => {
      const { data: linked, error: lError } = await service
        .from("payments")
        .update({ confirmation_document_version_id: versionId })
        .eq("id", p.id)
        .is("confirmation_document_version_id", null)
        .select("id");
      if (lError) throw new Error(`link failed: ${lError.code}`);
      return !!linked?.length;
    }, { destination: "payment_confirmations", meta: { docref: p.confirmation_no, period: inv.period_start.slice(0, 7) } });
    return true;
  } catch (e) {
    console.error("Could not create the payment confirmation:", (e as Error).message);
    return false;
  }
}

/** Records the payment (the database validates and moves the invoice), links the receipt, renders the PDF, notifies. */
export async function recordPaymentWith(deps: { user: Db; service: Db }, input: RecordPaymentInput): Promise<ActionResult> {
  const p = recordPaymentSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? GENERIC };
  const d = p.data;
  const { user, service } = deps;
  const { data: inv } = await service.from("invoices").select("employee_id").eq("id", d.invoiceId).maybeSingle();
  if (!inv) return { ok: false, error: "Invoice not found." };

  if (d.receiptVersionId) {
    const { data: v } = await service
      .from("employee_document_versions")
      .select("employee_documents!employee_document_versions_document_id_fkey(employee_id, type)")
      .eq("id", d.receiptVersionId)
      .maybeSingle();
    const doc = v?.employee_documents;
    if (!doc || doc.employee_id !== inv.employee_id || doc.type !== "transfer_receipt") return { ok: false, error: "That file isn't a transfer receipt for this contractor." };
  }
  const n = (v?: string) => (v ? (v as unknown as number) : undefined); // decimal strings passed verbatim
  const { data: id, error } = await user.rpc("record_payment", {
    p_invoice: d.invoiceId,
    p_paid_on: d.paidOn,
    p_method: d.method,
    p_amount_sent: d.amountSent as unknown as number,
    p_currency: d.currency,
    p_amount_received: n(d.amountReceived),
    p_recipient_currency: d.recipientCurrency || undefined,
    p_aud_debited: n(d.audDebited),
    p_fx_rate: n(d.fxRate),
    p_fees: n(d.fees),
    p_fee_currency: d.feeCurrency || undefined,
    p_transaction_ref: d.transactionRef || undefined,
    p_notes: d.notes || undefined,
    p_idempotency: d.idempotencyKey,
  });
  if (error || !id) return failure(error ?? {}, "record the payment");

  if (d.receiptVersionId) {
    const { error: rError } = await service.from("payments").update({ receipt_document_version_id: d.receiptVersionId }).eq("id", id).is("receipt_document_version_id", null);
    if (rError) console.error("Could not link the transfer receipt:", rError.code);
    else {
      const { data: pay } = await service.from("payments").select("confirmation_no, invoices(period_start)").eq("id", id).single();
      const start = Array.isArray(pay?.invoices) ? pay.invoices[0]?.period_start : pay?.invoices?.period_start;
      if (pay && start) await enqueueDocumentSync(d.receiptVersionId, "transfer_evidence", { docref: pay.confirmation_no, period: start.slice(0, 7) }, { db: service });
    }
  }
  await generateConfirmationPdf(service, id);

  const { data: org } = await service.from("org_settings").select("org_name").maybeSingle();
  const link = "/payments/history";
  await notifyUser(inv.employee_id, {
    kind: "payment_recorded",
    title: "A payment was recorded for you",
    link,
    dedupeKey: `payment:${id}:recorded`,
    email: { templateKey: "payment_recorded", values: { org_name: org?.org_name ?? "", invoice_link: `${origin("NEXT_PUBLIC_STAFF_ORIGIN")}${link}` } },
  }).catch((e) => console.error("Could not notify the contractor about the payment:", e));
  return { ok: true };
}

export async function verifyPaymentWith(user: Db, id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return { ok: false, error: GENERIC };
  const { error } = await user.rpc("verify_payment", { p_id: id });
  return error ? failure(error, "verify the payment") : { ok: true };
}

export async function acknowledgePaymentWith(user: Db, input: { id: string; ok: boolean; note?: string }): Promise<ActionResult> {
  if (!z.uuid().safeParse(input.id).success) return { ok: false, error: GENERIC };
  const { error } = await user.rpc("acknowledge_payment", { p_id: input.id, p_ok: input.ok, p_note: input.note?.trim() || undefined });
  if (error) return failure(error, "answer the payment");
  if (!input.ok) {
    const admins = await activeAdminIds();
    await notifyEach(admins, { kind: "payment_disputed", title: "A contractor reported a payment discrepancy", link: "/finance?tab=payments", dedupeKey: `payment:${input.id}:disputed` });
  }
  return { ok: true };
}

/** Cron: renders confirmations that are still missing (up to 10 per tick). */
export async function sweepConfirmations(service: Db): Promise<number> {
  const { data, error } = await service.from("payments").select("id").is("confirmation_document_version_id", null).limit(10);
  if (error) throw new Error(`pending confirmations: ${error.code}`);
  let n = 0;
  for (const p of data ?? []) if (await generateConfirmationPdf(service, p.id)) n++;
  return n;
}

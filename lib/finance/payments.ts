import { z } from "zod";
import type { Database } from "@/lib/database.types";

export type PaymentVerification = Database["public"]["Enums"]["payment_verification"];
export type PaymentMethod = Database["public"]["Enums"]["payment_method"];

export const METHOD_LABELS: Record<PaymentMethod, string> = { bank_transfer: "Bank transfer", wise: "Wise", other: "Other" };

/** The four states stay distinct everywhere; "confirmed" reads differently to the contractor and to admins. */
export const verificationLabel = (v: PaymentVerification, viewer: "admin" | "contractor"): string =>
  ({
    recorded: "Recorded by admin",
    verified: "Verified",
    acknowledged: viewer === "contractor" ? "Receipt confirmed by you" : "Receipt confirmed by contractor",
    disputed: "Discrepancy reported",
  })[v];

const money = z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, "Use an amount with up to 2 decimals.");
const optMoney = money.or(z.literal("")).optional();
const ccy = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code.");
const optCcy = ccy.or(z.literal("")).optional();

export const recordPaymentSchema = z.object({
  invoiceId: z.uuid(),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the payment date."),
  method: z.enum(["bank_transfer", "wise", "other"]),
  amountSent: money,
  currency: ccy,
  amountReceived: optMoney,
  recipientCurrency: optCcy,
  audDebited: optMoney,
  fxRate: z.string().trim().regex(/^\d{1,10}(\.\d{1,8})?$/, "Use a rate with up to 8 decimals.").or(z.literal("")).optional(),
  fees: optMoney,
  feeCurrency: optCcy,
  transactionRef: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(1000).optional(),
  receiptVersionId: z.uuid().optional(),
  idempotencyKey: z.uuid(),
});
export type RecordPaymentInput = z.input<typeof recordPaymentSchema>;

/** Rows for the history lists (admin profile Finance tab, staff Payments → History). Amounts are SQL strings. */
export type HistoryInvoice = {
  id: string;
  number: string | null;
  status: Database["public"]["Enums"]["invoice_status"];
  period_start: string;
  currency: string;
  total: string;
  outstanding: string | null;
  document_version_id: string | null;
  statement_document_version_id: string | null;
  payments: Array<{
    id: string;
    confirmation_no: string;
    paid_on: string;
    method: PaymentMethod;
    amount_sent: string;
    currency: string;
    transaction_ref: string | null;
    verification: PaymentVerification;
    discrepancy_note: string | null;
    has_receipt: boolean;
    confirmation_document_version_id: string | null;
  }>;
};

export const HISTORY_SELECT =
  "id, number, status, period_start, currency, total::text, outstanding, document_version_id, statement_document_version_id, payments(id, confirmation_no, paid_on, method, amount_sent::text, currency, transaction_ref, verification, discrepancy_note, receipt_document_version_id, confirmation_document_version_id)";

type RawHistory = Omit<HistoryInvoice, "payments" | "total"> & {
  total: unknown;
  payments: Array<Omit<HistoryInvoice["payments"][number], "has_receipt" | "amount_sent"> & { amount_sent: unknown; receipt_document_version_id: string | null }>;
};
export function toHistory(rows: unknown): HistoryInvoice[] {
  return (rows as RawHistory[]).map(({ payments, total, ...i }) => ({
    ...i,
    total: total as string,
    payments: [...payments]
      .sort((a, b) => a.confirmation_no.localeCompare(b.confirmation_no, undefined, { numeric: true }))
      .map(({ receipt_document_version_id, amount_sent, ...p }) => ({ ...p, amount_sent: amount_sent as string, has_receipt: !!receipt_document_version_id })),
  }));
}

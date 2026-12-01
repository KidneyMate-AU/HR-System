import { z } from "zod";
import type { Database } from "@/lib/database.types";

export type InvoiceStatus = Database["public"]["Enums"]["invoice_status"];
export type InvoiceReviewAction = Database["public"]["Enums"]["invoice_review_action"];

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  under_review: "Under review",
  changes_requested: "Changes requested",
  approved_for_payment: "Approved for payment",
  partially_paid: "Partially paid",
  paid: "Paid",
  cancelled: "Cancelled",
};

export const UNAPPROVED_NOTE =
  "Unapproved days aren't included. You can request a correction, wait for approval, or invoice the approved amount now and add a supplementary invoice later.";
export const NO_TAX_NOTE = "No GST, PAYG withholding or superannuation has been applied.";

/**
 * Fills {contractorCode}, {YYYY}, {MM} and {seq:N}; any other token stays literal.
 * Mirrors public.render_invoice_number() (tests share one fixture list).
 */
export function renderInvoiceNumber(pattern: string, code: string, periodEnd: string, seq: number): string {
  const [yyyy = "", mm = ""] = periodEnd.split("-");
  return pattern
    .replaceAll("{contractorCode}", code)
    .replaceAll("{YYYY}", yyyy)
    .replaceAll("{MM}", mm)
    .replace(/\{seq:(\d{1,2})\}/g, (_, n: string) => String(seq).padStart(Number(n), "0"));
}

// Amounts stay decimal strings; SQL validates and sums them.
export const reimbursementSchema = z.object({
  description: z.string().trim().min(1, "Describe the expense.").max(200),
  amount: z
    .string()
    .trim()
    .regex(/^\d{1,12}(\.\d{1,2})?$/, "Use an amount with up to 2 decimals.")
    .refine((v) => /[1-9]/.test(v), "Must be more than zero."),
  receipt_version_id: z.uuid().optional(),
});
export type Reimbursement = z.infer<typeof reimbursementSchema>;

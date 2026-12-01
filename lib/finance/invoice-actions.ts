"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import {
  generateInvoicePdfs,
  GENERIC,
  type InvoicePreview,
  prepareInvoiceWith,
  recordAdjustmentWith,
  reviewInvoiceWith,
  submitInvoiceWith,
} from "./invoice-service";
import type { InvoiceReviewAction, Reimbursement } from "./invoices";

export async function prepareInvoice(input: {
  month: string;
  kind: "standard" | "supplementary";
  reimbursements: Reimbursement[];
  idempotencyKey: string;
}): Promise<ActionResult & { preview?: InvoicePreview }> {
  await requireEmployee();
  return prepareInvoiceWith(await createServerSupabase(), input);
}

export async function submitInvoice(input: {
  invoiceId: string;
  statementTotal: string;
  external?: { number: string; versionId: string };
}): Promise<ActionResult & { number?: string }> {
  await requireEmployee();
  const res = await submitInvoiceWith({ user: await createServerSupabase(), service: createAdminSupabase() }, input);
  if (res.ok) revalidatePath("/payments");
  return res;
}

export async function reviewInvoice(input: {
  invoiceId: string;
  action: InvoiceReviewAction;
  note?: string;
  lineId?: string;
}): Promise<ActionResult> {
  await requireAdmin();
  const res = await reviewInvoiceWith({ user: await createServerSupabase(), service: createAdminSupabase() }, input);
  if (res.ok) revalidatePath("/finance", "layout");
  return res;
}

export async function recordAdjustment(input: { invoiceId: string; amount: string; reason: string }): Promise<ActionResult> {
  await requireAdmin();
  const res = await recordAdjustmentWith(await createServerSupabase(), input);
  if (res.ok) revalidatePath("/finance", "layout");
  return res;
}

/** Renders missing PDFs again from the frozen snapshot. */
export async function regenerateInvoicePdfs(invoiceId: string): Promise<ActionResult> {
  await requireAdmin();
  if (!z.uuid().safeParse(invoiceId).success) return { ok: false, error: GENERIC };
  const ok = await generateInvoicePdfs(createAdminSupabase(), invoiceId);
  revalidatePath("/finance", "layout");
  return ok ? { ok: true } : { ok: false, error: "The PDF couldn't be created. Please try again." };
}

"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { feeTermsSchema, monthTargetSchema } from "@/lib/finance/fees";
import { createServerSupabase } from "@/lib/supabase/server";
import { fieldErrorsOf } from "@/lib/validation";

const GENERIC_ERROR = "Something went wrong. Please try again.";
const str = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
};

async function isContractor(supabase: Awaited<ReturnType<typeof createServerSupabase>>, id: string) {
  const { data } = await supabase.from("employees").select("engagement_type").eq("id", id).maybeSingle();
  return data?.engagement_type === "contractor";
}

/** Adds effective-dated terms. Terms are insert-only: a change is a new row from a later date. */
export async function createFeeTerms(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = feeTermsSchema.safeParse({
    employeeId: str(form, "employeeId"),
    effectiveFrom: str(form, "effectiveFrom"),
    method: str(form, "method"),
    monthlyFee: str(form, "monthlyFee"),
    hourlyRate: str(form, "hourlyRate"),
    currency: str(form, "currency").toUpperCase(),
    weeklyTargetHours: str(form, "weeklyTargetHours"),
    monthlyTargetHours: str(form, "monthlyTargetHours"),
    targetBasis: str(form, "targetBasis"),
    additionalHoursPolicy: str(form, "additionalHoursPolicy"),
    additionalRate: str(form, "additionalRate"),
    reimbursementsAllowed: form.get("reimbursementsAllowed") === "on",
    paymentTermsDays: str(form, "paymentTermsDays"),
    reason: str(form, "reason"),
    agreementId: str(form, "agreementId"),
  });
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  const d = parsed.data;

  const supabase = await createServerSupabase();
  if (!(await isContractor(supabase, d.employeeId))) return { ok: false, error: GENERIC_ERROR };
  const row = {
    employee_id: d.employeeId,
    effective_from: d.effectiveFrom,
    method: d.method,
    monthly_fee: d.monthlyFee,
    hourly_rate: d.hourlyRate,
    currency: d.currency,
    weekly_target_hours: d.weeklyTargetHours,
    monthly_target_hours: d.monthlyTargetHours,
    target_basis: d.targetBasis,
    additional_hours_policy: d.additionalHoursPolicy,
    additional_rate: d.additionalRate,
    reimbursements_allowed: d.reimbursementsAllowed,
    payment_terms_days: d.paymentTermsDays,
    reason: d.reason,
    agreement_id: d.agreementId,
    created_by: admin.id,
  };
  // Decimal strings go to PostgREST verbatim (the generated types say number) so they never become floats.
  const { error } = await supabase.from("service_fee_terms").insert(row as unknown as never);
  if (error) {
    if (error.code === "23505") return { ok: false, error: "Terms already start on that date.", fieldErrors: { effectiveFrom: "Pick another date." } };
    return { ok: false, error: GENERIC_ERROR };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** Records the explicitly agreed target for one month (used when the basis is "agreed"). */
export async function setMonthTarget(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = monthTargetSchema.safeParse({
    employeeId: str(form, "employeeId"),
    month: str(form, "month"),
    targetHours: str(form, "targetHours"),
    reason: str(form, "reason"),
  });
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  const d = parsed.data;

  const supabase = await createServerSupabase();
  if (!(await isContractor(supabase, d.employeeId))) return { ok: false, error: GENERIC_ERROR };
  const row = { employee_id: d.employeeId, month: d.month, target_hours: d.targetHours, reason: d.reason, created_by: admin.id };
  const { error } = await supabase.from("service_month_targets").insert(row as unknown as never);
  if (error) {
    if (error.code === "23505") return { ok: false, error: "That month already has an agreed target.", fieldErrors: { month: "Already set." } };
    return { ok: false, error: GENERIC_ERROR };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

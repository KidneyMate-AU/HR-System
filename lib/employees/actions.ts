"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { createEmployeeRecord, GENERIC_ERROR, type LinkDelivery } from "@/lib/employees/account-service";
import {
  employmentDetailsSchema,
  PERSONAL_DETAIL_COLUMNS,
  personalDetailsPatch,
} from "@/lib/employees/schema";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { fieldErrorsOf } from "@/lib/validation";

const CHECK_FIELDS = "Check the highlighted fields.";
// Server Actions are public endpoints: a bound id arrives as whatever the caller sent.
const employeeIdSchema = z.uuid();

function text(form: FormData, key: string): string | undefined {
  const v = form.get(key);
  return typeof v === "string" ? v : undefined;
}

export async function createEmployee(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult & { employeeId?: string; delivery?: LinkDelivery }> {
  const admin = await requireAdmin();
  // createEmployeeRecord validates; a missing field arrives as "" and fails there.
  const res = await createEmployeeRecord(
    createAdminSupabase(),
    {
      fullName: text(form, "fullName") ?? "",
      email: text(form, "email") ?? "",
      employeeCode: text(form, "employeeCode") ?? "",
      jobTitle: text(form, "jobTitle") ?? "",
      departmentId: text(form, "departmentId") ?? "",
      startDate: text(form, "startDate") ?? "",
    },
    admin.id,
  );
  // A failure with an employeeId means the account exists (only the email failed).
  if (res.ok || res.employeeId) revalidatePath("/admin", "layout");
  if (!res.ok) return res;
  return { ok: true, employeeId: res.employeeId, delivery: res.delivery };
}

/** Employment and compensation fields, written with the admin's own client (RLS). */
export async function updateEmploymentDetails(
  employeeId: string,
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  if (!employeeIdSchema.safeParse(employeeId).success) return { ok: false, error: GENERIC_ERROR };
  const parsed = employmentDetailsSchema.safeParse({
    jobTitle: text(form, "jobTitle"),
    departmentId: text(form, "departmentId"),
    employmentType: text(form, "employmentType"),
    startDate: text(form, "startDate"),
    endDate: text(form, "endDate"),
    weeklyHours: text(form, "weeklyHours"),
    compensationAmount: text(form, "compensationAmount"),
    compensationCurrency: text(form, "compensationCurrency"),
    compensationPeriod: text(form, "compensationPeriod"),
    probationMonths: text(form, "probationMonths"),
  });
  if (!parsed.success) return { ok: false, error: CHECK_FIELDS, fieldErrors: fieldErrorsOf(parsed.error) };
  const v = parsed.data;

  const supabase = await createServerSupabase();
  // As at creation, an archived department can't be chosen.
  const { data: department, error: departmentError } = await supabase
    .from("departments")
    .select("id")
    .eq("id", v.departmentId)
    .is("archived_at", null)
    .maybeSingle();
  if (departmentError) return { ok: false, error: GENERIC_ERROR };
  if (!department) {
    return { ok: false, error: CHECK_FIELDS, fieldErrors: { departmentId: "Choose a department." } };
  }

  const { data, error } = await supabase
    .from("employees")
    .update({
      job_title: v.jobTitle,
      department_id: v.departmentId,
      employment_type: v.employmentType,
      start_date: v.startDate,
      end_date: v.endDate ?? null,
      weekly_hours: v.weeklyHours,
      compensation_amount: v.compensationAmount,
      compensation_currency: v.compensationCurrency,
      compensation_period: v.compensationPeriod,
      probation_months: v.probationMonths,
    })
    .eq("id", employeeId)
    .select("id");
  if (error) {
    if (error.code === "23503") {
      return { ok: false, error: CHECK_FIELDS, fieldErrors: { departmentId: "Choose a department." } };
    }
    return { ok: false, error: GENERIC_ERROR };
  }
  if (!data.length) return { ok: false, error: GENERIC_ERROR };
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** The `update_my_profile` whitelist, edited by an admin with their own client (RLS). */
export async function updatePersonalDetailsAsAdmin(
  employeeId: string,
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  if (!employeeIdSchema.safeParse(employeeId).success) return { ok: false, error: GENERIC_ERROR };
  // Only the submitted keys are written, so a field missing from the form is never nulled.
  const submitted = Object.fromEntries(
    Object.keys(PERSONAL_DETAIL_COLUMNS).map((k) => [k, text(form, k)]),
  );
  const parsed = personalDetailsPatch(submitted);
  if (!parsed.success) return { ok: false, error: CHECK_FIELDS, fieldErrors: fieldErrorsOf(parsed.error) };
  if (Object.keys(parsed.patch).length === 0) return { ok: false, error: GENERIC_ERROR };

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("employees")
    .update(parsed.patch)
    .eq("id", employeeId)
    .select("id");
  if (error || !data.length) return { ok: false, error: GENERIC_ERROR };
  revalidatePath("/admin", "layout");
  return { ok: true };
}

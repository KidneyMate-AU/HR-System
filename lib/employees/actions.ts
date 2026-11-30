"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { createEmployeeRecord, GENERIC_ERROR, type LinkDelivery } from "@/lib/employees/account-service";
import { employmentDetailsSchema, personalDetailsSchema } from "@/lib/employees/schema";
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
  if (!res.ok) return res;
  revalidatePath("/admin", "layout");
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
  const parsed = personalDetailsSchema.safeParse({
    preferredName: text(form, "preferredName"),
    phone: text(form, "phone"),
    dateOfBirth: text(form, "dateOfBirth"),
    addressLine1: text(form, "addressLine1"),
    addressLine2: text(form, "addressLine2"),
    city: text(form, "city"),
    stateRegion: text(form, "stateRegion"),
    postcode: text(form, "postcode"),
    country: text(form, "country"),
    linkedinUrl: text(form, "linkedinUrl"),
    portfolioUrl: text(form, "portfolioUrl"),
  });
  if (!parsed.success) return { ok: false, error: CHECK_FIELDS, fieldErrors: fieldErrorsOf(parsed.error) };
  const v = parsed.data;

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("employees")
    .update({
      preferred_name: v.preferredName,
      phone: v.phone,
      date_of_birth: v.dateOfBirth,
      address_line1: v.addressLine1,
      address_line2: v.addressLine2,
      city: v.city,
      state_region: v.stateRegion,
      postcode: v.postcode,
      country: v.country,
      linkedin_url: v.linkedinUrl,
      portfolio_url: v.portfolioUrl,
    })
    .eq("id", employeeId)
    .select("id");
  if (error || !data.length) return { ok: false, error: GENERIC_ERROR };
  revalidatePath("/admin", "layout");
  return { ok: true };
}

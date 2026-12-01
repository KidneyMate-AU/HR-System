import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { contractorDetailsSchema, employmentDetailsSchema } from "@/lib/employees/schema";
import { fieldErrorsOf } from "@/lib/validation";

export const CHECK_FIELDS = "Check the highlighted fields.";
const GENERIC_ERROR = "Something went wrong. Please try again.";
const CHOOSE_DEPARTMENT = "Choose a department.";

type Result = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * Writes an employee's employment and compensation fields. The action passes the
 * admin's own client, so RLS still governs the write; tests may inject another client.
 *
 * An employee may stay in a department that has since been archived (so the admin can
 * still edit other fields), but can't be moved into an archived one.
 */
export async function updateEmploymentRecord(
  client: SupabaseClient<Database>,
  employeeId: string,
  input: Record<string, unknown>,
): Promise<Result> {
  const parsed = employmentDetailsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: CHECK_FIELDS, fieldErrors: fieldErrorsOf(parsed.error) };
  const v = parsed.data;

  const { data: current, error: currentError } = await client
    .from("employees")
    .select("department_id")
    .eq("id", employeeId)
    .maybeSingle();
  if (currentError || !current) return { ok: false, error: GENERIC_ERROR };

  if (v.departmentId !== current.department_id) {
    const { data: department, error: departmentError } = await client
      .from("departments")
      .select("id")
      .eq("id", v.departmentId)
      .is("archived_at", null)
      .maybeSingle();
    if (departmentError) return { ok: false, error: GENERIC_ERROR };
    if (!department) return { ok: false, error: CHECK_FIELDS, fieldErrors: { departmentId: CHOOSE_DEPARTMENT } };
  }

  const { data, error } = await client
    .from("employees")
    .update({
      job_title: v.jobTitle,
      department_id: v.departmentId,
      employment_type: v.employmentType,
      ...(v.engagementType ? { engagement_type: v.engagementType } : {}),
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
      return { ok: false, error: CHECK_FIELDS, fieldErrors: { departmentId: CHOOSE_DEPARTMENT } };
    }
    return { ok: false, error: GENERIC_ERROR };
  }
  if (!data.length) return { ok: false, error: GENERIC_ERROR };
  return { ok: true };
}

/** Writes a contractor's profile fields. The admin's own client, so RLS still governs. */
export async function updateContractorRecord(
  client: SupabaseClient<Database>,
  employeeId: string,
  input: Record<string, unknown>,
): Promise<Result> {
  const parsed = contractorDetailsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: CHECK_FIELDS, fieldErrors: fieldErrorsOf(parsed.error) };
  const v = parsed.data;
  const { data, error } = await client
    .from("employees")
    .update({
      legal_name: v.legalName,
      tax_residency: v.taxResidency,
      business_status: v.businessStatus,
      business_name: v.businessName,
      tax_identifiers: v.taxIdentifiers,
      service_title: v.serviceTitle,
      service_scope: v.serviceScope,
      agreement_reference: v.agreementReference,
      preferred_payment_method: v.preferredPaymentMethod,
    })
    .eq("id", employeeId)
    .eq("engagement_type", "contractor")
    .select("id");
  if (error || !data.length) return { ok: false, error: GENERIC_ERROR };
  return { ok: true };
}

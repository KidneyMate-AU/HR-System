"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/auth/actions";
import { getCurrentAppUser, requireAdmin } from "@/lib/auth/guards";
import { createServerSupabase } from "@/lib/supabase/server";
import { isSupportedTimeZone } from "@/lib/time/zones";
import {
  departmentArchivedSchema,
  departmentIdSchema,
  departmentNameSchema,
  legalEntitySchema,
  organisationSchema,
} from "@/lib/settings/schema";
import { fieldErrorsOf } from "@/lib/validation";

const DUPLICATE_DEPARTMENT = "A department with that name already exists.";
const GENERIC_ERROR = "Something went wrong. Please try again.";

function text(form: FormData, key: string): string | undefined {
  const v = form.get(key);
  return typeof v === "string" ? v : undefined;
}

const blankToNull = (v: string | undefined) => (v && v.length > 0 ? v : null);

export async function updateOrganisation(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const parsed = organisationSchema.safeParse({
    orgName: text(form, "orgName"),
    legalName: text(form, "legalName"),
    abn: text(form, "abn"),
    companyAddress: text(form, "companyAddress"),
    companyEmail: text(form, "companyEmail"),
    companyPhone: text(form, "companyPhone"),
    website: text(form, "website"),
    signatoryName: text(form, "signatoryName"),
    signatoryTitle: text(form, "signatoryTitle"),
    brandAccent: text(form, "brandAccent"),
    reportingTz: text(form, "reportingTz"),
  });
  if (!parsed.success) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const v = parsed.data;

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("org_settings")
    .update({
      org_name: v.orgName,
      legal_name: blankToNull(v.legalName),
      abn: blankToNull(v.abn),
      company_address: blankToNull(v.companyAddress),
      company_email: blankToNull(v.companyEmail),
      company_phone: blankToNull(v.companyPhone),
      website: blankToNull(v.website),
      signatory_name: blankToNull(v.signatoryName),
      signatory_title: blankToNull(v.signatoryTitle),
      brand_accent: v.brandAccent,
      reporting_tz: v.reportingTz,
    })
    .eq("id", true)
    .select("id");
  if (error || !data?.length) return { ok: false, error: GENERIC_ERROR };

  revalidatePath("/admin", "layout");
  return { ok: true };
}

export async function createDepartment(
  _prev: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  await requireAdmin();
  const parsed = departmentNameSchema.safeParse(text(form, "name"));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Enter a department name.",
      fieldErrors: { name: parsed.error.issues[0]?.message ?? "Enter a department name." },
    };
  }
  const supabase = await createServerSupabase();
  const { error } = await supabase.from("departments").insert({ name: parsed.data });
  if (error) {
    return { ok: false, error: error.code === "23505" ? DUPLICATE_DEPARTMENT : GENERIC_ERROR };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

export async function renameDepartment(id: string, name: string): Promise<ActionResult> {
  await requireAdmin();
  // Server Actions are public endpoints: arguments arrive as whatever the caller sent.
  if (!departmentIdSchema.safeParse(id).success) return { ok: false, error: GENERIC_ERROR };
  const parsed = departmentNameSchema.safeParse(name);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Enter a department name." };
  }
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("departments")
    .update({ name: parsed.data })
    .eq("id", id)
    .select("id");
  if (error) {
    return { ok: false, error: error.code === "23505" ? DUPLICATE_DEPARTMENT : GENERIC_ERROR };
  }
  if (!data?.length) return { ok: false, error: GENERIC_ERROR };
  revalidatePath("/admin", "layout");
  return { ok: true };
}

export async function setDepartmentArchived(id: string, archived: boolean): Promise<ActionResult> {
  await requireAdmin();
  if (!departmentIdSchema.safeParse(id).success || !departmentArchivedSchema.safeParse(archived).success) {
    return { ok: false, error: GENERIC_ERROR };
  }
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("departments")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id");
  if (error || !data?.length) return { ok: false, error: GENERIC_ERROR };
  revalidatePath("/admin", "layout");
  return { ok: true };
}

export async function setDisplayTimeZone(tz: string): Promise<ActionResult> {
  if (!(await getCurrentAppUser())) return { ok: false, error: "Please sign in again." };
  if (!isSupportedTimeZone(tz)) return { ok: false, error: "Choose a supported time zone." };
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("set_display_tz", { p_tz: tz });
  if (error) return { ok: false, error: GENERIC_ERROR };
  revalidatePath("/staff", "layout");
  revalidatePath("/admin", "layout");
  return { ok: true };
}

export async function updateLegalEntity(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  await requireAdmin();
  const parsed = legalEntitySchema.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
  if (!parsed.success) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const v = parsed.data;
  const { data, error } = await (await createServerSupabase())
    .from("org_settings")
    .update({
      legal_name: v.legalName ?? null,
      abn: v.abn ?? null,
      acn: v.acn ?? null,
      company_address: v.companyAddress ?? null,
      registered_country: v.registeredCountry ?? null,
      signatory_name: v.signatoryName ?? null,
      signatory_title: v.signatoryTitle ?? null,
      gst_status: v.gstStatus,
      billing_email: v.billingEmail ?? null,
      reporting_currency: v.reportingCurrency,
      default_payment_terms_days: v.defaultPaymentTermsDays,
      invoice_number_pattern: v.invoiceNumberPattern,
      invoice_request_opens_days_before: v.invoiceRequestOpensDaysBefore,
    })
    .eq("id", true)
    .select("id");
  if (error || !data?.length) return { ok: false, error: GENERIC_ERROR };
  revalidatePath("/admin", "layout");
  return { ok: true };
}

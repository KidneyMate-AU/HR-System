import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { escapeMarkdown, renderMergeFields } from "@/lib/email/merge";
import { EMPLOYMENT_TYPE_LABELS } from "@/lib/employees/labels";
import type { EmployeeProfile } from "@/lib/employees/queries";

export type OrgSettingsRow = Database["public"]["Tables"]["org_settings"]["Row"];

export const OFFER_MERGE_FIELDS = [
  "employee_name",
  "employee_address",
  "job_title",
  "employment_type",
  "department",
  "commencement_date",
  "compensation",
  "working_hours",
  "probation_period",
  "employment_conditions",
  "signatory_name",
  "signatory_title",
  "company_name",
  "company_details",
  "offer_date",
  // Contractor
  "contractor_name",
  "business_name",
  "tax_residency",
  "service_title",
  "service_scope",
  "agreement_reference",
  "expiry_date",
  // Fee terms in effect at issue
  "fee_method",
  "monthly_fee",
  "hourly_rate",
  "fee_currency",
  "weekly_target_hours",
  "monthly_target_hours",
  "payment_terms_days",
  "additional_hours_policy",
  // Legal entity
  "trading_name",
  "entity_legal_name",
  "abn",
  "acn",
  "registered_address",
  "registered_country",
] as const;

/** The fee terms an agreement quotes (a row of service_fee_terms). */
export type FeeTerms = {
  method: string;
  monthly_fee: number | string | null;
  hourly_rate: number | string | null;
  currency: string;
  weekly_target_hours: number | string | null;
  monthly_target_hours: number | string | null;
  payment_terms_days: number | null;
  additional_hours_policy: string | null;
};

const FEE_METHOD_WORDS: Record<string, string> = {
  proportional_monthly: "A monthly fee, paid in proportion to approved hours against the monthly target",
  fixed_monthly: "A fixed monthly fee",
  hourly: "An hourly rate on approved hours",
};
const ADDITIONAL_WORDS: Record<string, string> = {
  standard_rate: "Additional approved hours are paid at the standard rate",
  separate_rate: "Additional approved hours are paid at a separate agreed rate",
  included: "Additional hours are included in the fee",
  requires_approval: "Additional hours need separate approval before they are paid",
};
const FEE_FIELDS = [
  "fee_method", "monthly_fee", "hourly_rate", "fee_currency", "weekly_target_hours",
  "monthly_target_hours", "payment_terms_days", "additional_hours_policy",
] as const;

const PERIOD_SUFFIX = { hourly: "per hour", monthly: "per month", annual: "per year" } as const;

function longDate(date: Date, timeZone: string): string {
  try {
    return date.toLocaleDateString("en-AU", { timeZone, day: "numeric", month: "long", year: "numeric" });
  } catch {
    return date.toLocaleDateString("en-AU", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
  }
}

/** Company name and contact lines shared by the merge fields and the PDF footer. */
/** "12 345 678 901" for an 11-digit ABN; anything else is shown as typed, and blank renders nothing. */
export function formatAbn(abn: string | null | undefined): string {
  const t = abn?.trim() ?? "";
  const d = t.replace(/\s+/g, "");
  return /^\d{11}$/.test(d) ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : t;
}

export function companyDetailsLines(org: OrgSettingsRow): string[] {
  const lines: (string | null)[] = [
    org.legal_name?.trim() || org.org_name,
    org.abn?.trim() ? `ABN ${formatAbn(org.abn)}` : null,
    org.company_address?.trim() || null,
    org.company_email?.trim() || null,
    org.company_phone?.trim() || null,
    org.website?.trim() || null,
  ];
  return lines.filter((l): l is string => !!l);
}

/** Header lines from a frozen invoice entity_snapshot, so re-renders never pick up later settings edits. */
export function snapshotDetailsLines(e: { trading_name?: string | null; legal_name?: string | null; abn?: string | null; registered_address?: string | null }): string[] {
  return [e.legal_name?.trim() || e.trading_name || "", e.abn?.trim() ? `ABN ${formatAbn(e.abn)}` : "", e.registered_address?.trim() ?? ""].filter(Boolean);
}

export type OfferProfile = Partial<
  Pick<EmployeeProfile, "legal_name" | "business_name" | "tax_residency" | "service_title" | "service_scope" | "agreement_reference" | "end_date">
> &
  Pick<
  EmployeeProfile,
  | "fullName"
  | "address_line1"
  | "address_line2"
  | "city"
  | "state_region"
  | "postcode"
  | "job_title"
  | "employment_type"
  | "department"
  | "start_date"
  | "compensation_amount"
  | "compensation_currency"
  | "compensation_period"
  | "weekly_hours"
  | "probation_months"
  >;

/** Raw (unescaped) merge values for an employee's offer. */
export function offerMergeValues(
  profile: OfferProfile,
  org: OrgSettingsRow,
  today: Date,
  /** The fee terms in effect on the issue date, or null when there are none (fields show a placeholder). */
  fees: FeeTerms | null = null,
): Record<string, string> {
  const tz = org.reporting_tz || "UTC";
  const locality = [profile.city, profile.state_region, profile.postcode].map((s) => s?.trim()).filter(Boolean).join(" ");
  const address = [profile.address_line1?.trim(), profile.address_line2?.trim(), locality].filter(Boolean).join("\n");

  const compensation =
    profile.compensation_amount === null || profile.compensation_amount === undefined
      ? ""
      : [
          `${profile.compensation_currency} ${Number(profile.compensation_amount).toLocaleString("en-AU", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}`,
          profile.compensation_period ? PERIOD_SUFFIX[profile.compensation_period] : "",
        ]
          .filter(Boolean)
          .join(" ");

  const hours =
    profile.weekly_hours === null || profile.weekly_hours === undefined ? "" : `${Number(profile.weekly_hours)} hours per week`;
  const months = profile.probation_months ?? 0;
  const probation = months > 0 ? `${months} ${months === 1 ? "month" : "months"}` : "None";
  const start = profile.start_date ? new Date(`${profile.start_date}T00:00:00Z`) : null;

  return {
    employee_name: profile.fullName,
    employee_address: address,
    job_title: profile.job_title,
    employment_type: profile.employment_type ? EMPLOYMENT_TYPE_LABELS[profile.employment_type] : "",
    department: profile.department?.name ?? "",
    commencement_date: start ? longDate(start, "UTC") : "",
    compensation,
    working_hours: hours,
    probation_period: probation,
    employment_conditions: "",
    signatory_name: org.signatory_name?.trim() ?? "",
    signatory_title: org.signatory_title?.trim() ?? "",
    company_name: org.legal_name?.trim() || org.org_name,
    company_details: companyDetailsLines(org).join("\n"),
    offer_date: longDate(today, tz),
    contractor_name: profile.legal_name?.trim() || profile.fullName,
    business_name: profile.business_name?.trim() ?? "",
    tax_residency: profile.tax_residency?.trim() ?? "",
    service_title: profile.service_title?.trim() ?? "",
    service_scope: profile.service_scope?.trim() ?? "",
    agreement_reference: profile.agreement_reference?.trim() ?? "",
    expiry_date: profile.end_date ? longDate(new Date(`${profile.end_date}T00:00:00Z`), "UTC") : "",
    ...feeValues(fees),
    trading_name: org.org_name,
    entity_legal_name: org.legal_name?.trim() || org.org_name,
    abn: org.abn?.trim() ? `ABN ${formatAbn(org.abn)}` : "",
    acn: org.acn?.trim() ? `ACN ${org.acn.trim()}` : "",
    registered_address: org.company_address?.trim() ?? "",
    registered_country: org.registered_country?.trim() ?? "",
  };
}

const money = (currency: string, n: number | string | null) =>
  n === null || n === undefined || n === ""
    ? ""
    : `${currency} ${Number(n).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const hours = (n: number | string | null) => (n === null || n === undefined || n === "" ? "" : String(Number(n)));

function feeValues(fees: FeeTerms | null): Record<(typeof FEE_FIELDS)[number], string> {
  if (!fees) return Object.fromEntries(FEE_FIELDS.map((f) => [f, `[${f.replace(/_/g, " ")} not set]`])) as Record<(typeof FEE_FIELDS)[number], string>;
  return {
    fee_method: FEE_METHOD_WORDS[fees.method] ?? fees.method,
    monthly_fee: money(fees.currency, fees.monthly_fee),
    hourly_rate: money(fees.currency, fees.hourly_rate),
    fee_currency: fees.currency,
    weekly_target_hours: hours(fees.weekly_target_hours),
    monthly_target_hours: hours(fees.monthly_target_hours),
    payment_terms_days: fees.payment_terms_days === null ? "" : String(fees.payment_terms_days),
    additional_hours_policy: fees.additional_hours_policy ? (ADDITIONAL_WORDS[fees.additional_hours_policy] ?? fees.additional_hours_policy) : "",
  };
}

/**
 * The fee terms in effect on a date. Task 2 owns service_fee_terms: until that table exists (or when no
 * row applies) this returns null and the merge fields show a placeholder.
 */
export async function feeTermsForMerge(db: SupabaseClient<Database>, employeeId: string, onDate: string): Promise<FeeTerms | null> {
  // The table isn't in the generated types on every branch, so the query is untyped.
  const { data, error } = await (db as unknown as SupabaseClient)
    .from("service_fee_terms")
    .select("method, monthly_fee, hourly_rate, currency, weekly_target_hours, monthly_target_hours, payment_terms_days, additional_hours_policy")
    .eq("employee_id", employeeId)
    .lte("effective_from", onDate)
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();
  return error || !data ? null : (data as FeeTerms);
}

/** Escapes markdown, and also breaks up `{{` so a merged value can't be merged again at issue. */
export const escapeOfferValue = (s: string) => escapeMarkdown(s).replace(/\{/g, "\\{");

/** Fills a template with markdown-escaped values; unknown fields render empty and are returned. */
export function renderOfferBody(template: string, values: Record<string, string>) {
  return renderMergeFields(template, values, escapeOfferValue);
}

const DATE_SENTINEL = "\u0000OFFERDATE\u0000";

/** Merges a new draft: everything is filled in except `{{offer_date}}`, which stays until the offer is issued. */
export function mergeDraftBody(template: string, values: Record<string, string>): string {
  return renderOfferBody(template, { ...values, offer_date: DATE_SENTINEL }).text.split(DATE_SENTINEL).join("{{offer_date}}");
}

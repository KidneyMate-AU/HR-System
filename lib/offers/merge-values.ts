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
export function companyDetailsLines(org: OrgSettingsRow): string[] {
  const lines: (string | null)[] = [
    org.legal_name?.trim() || org.org_name,
    org.abn?.trim() ? `ABN ${org.abn.trim()}` : null,
    org.company_address?.trim() || null,
    org.company_email?.trim() || null,
    org.company_phone?.trim() || null,
    org.website?.trim() || null,
  ];
  return lines.filter((l): l is string => !!l);
}

export type OfferProfile = Pick<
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
export function offerMergeValues(profile: OfferProfile, org: OrgSettingsRow, today: Date): Record<string, string> {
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
  };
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

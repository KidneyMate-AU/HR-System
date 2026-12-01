import { z } from "zod";

import { ENGAGEMENT_TYPES } from "@/lib/terms";

export const EMPLOYMENT_TYPES = ["full_time", "part_time", "casual", "contractor", "intern"] as const;
export const COMPENSATION_PERIODS = ["hourly", "monthly", "annual"] as const;

/** Form values arrive as strings: trimmed, and a blank one counts as not given. */
const blankToUndefined = (v: unknown) => {
  if (typeof v !== "string") return v;
  const t = v.trim();
  return t === "" ? undefined : t;
};

const isoDate = (message: string) => z.iso.date(message);

/** A required number from a form field; "" is missing (z.coerce would make it 0). */
function numberField(message: string) {
  return z.preprocess((v) => {
    const s = blankToUndefined(v);
    return typeof s === "string" ? Number(s) : s;
  }, z.number(message));
}

/**
 * A required non-negative decimal with at most two places, checked on the raw text
 * (a float check after Number() misjudges values such as 0.29 or 1234567890.12).
 */
function decimalField(message: string) {
  return z.preprocess(
    (v) => (typeof v === "number" ? String(v) : blankToUndefined(v)),
    z
      .string(message)
      .regex(/^\d+(\.\d{1,2})?$/, "Enter 0 or more, with at most two decimal places.")
      .transform(Number),
  );
}

const jobTitle = z
  .string("Enter a job title.")
  .trim()
  .min(1, "Enter a job title.")
  .max(120, "Must be 120 characters or fewer.");
const departmentId = z.uuid("Choose a department.");
const startDate = isoDate("Enter a valid start date.");

export const newEmployeeSchema = z.object({
  fullName: z
    .string("Enter the employee's full name.")
    .trim()
    .min(2, "Enter the employee's full name.")
    .max(120, "Must be 120 characters or fewer."),
  email: z
    .string("Enter a valid email address.")
    .trim()
    .toLowerCase()
    .max(254, "Must be 254 characters or fewer.")
    .email("Enter a valid email address."),
  employeeCode: z
    .string("Enter an employee ID.")
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,20}$/, "Use 2–20 letters, digits or hyphens."),
  jobTitle,
  departmentId,
  startDate,
  engagementType: z.enum(ENGAGEMENT_TYPES, "Choose a type.").default("employee"),
});

export type NewEmployeeInput = z.input<typeof newEmployeeSchema>;
export type NewEmployee = z.output<typeof newEmployeeSchema>;

export const employmentDetailsSchema = z
  .object({
    jobTitle,
    departmentId,
    employmentType: z.enum(EMPLOYMENT_TYPES, "Choose an employment type."),
    // Left alone when a form doesn't send it.
    engagementType: z.enum(ENGAGEMENT_TYPES, "Choose a type.").optional(),
    startDate,
    endDate: z.preprocess(blankToUndefined, isoDate("Enter a valid end date.").optional()),
    weeklyHours: decimalField("Enter the weekly hours.").pipe(
      z.number().max(168, "Must be between 0 and 168."),
    ),
    compensationAmount: decimalField("Enter the compensation amount.").pipe(
      z.number().max(9_999_999_999.99, "That amount is too large."),
    ),
    compensationCurrency: z
      .string("Enter a currency code such as AUD.")
      .trim()
      .regex(/^[A-Z]{3}$/, "Use a three-letter currency code such as AUD."),
    compensationPeriod: z.enum(COMPENSATION_PERIODS, "Choose a pay period."),
    probationMonths: numberField("Enter the probation period in months.").pipe(
      z.number().int("Use whole months.").min(0, "Must be between 0 and 24.").max(24, "Must be between 0 and 24."),
    ),
  })
  .refine((v) => v.endDate === undefined || v.endDate >= v.startDate, {
    path: ["endDate"],
    message: "The end date can't be before the start date.",
  });

export type EmploymentDetails = z.output<typeof employmentDetailsSchema>;

/** An optional text field: trimmed, blank becomes null (the database's CHECKs reject ''). */
function optionalText(max: number) {
  return z.preprocess(
    (v) => blankToUndefined(v) ?? null,
    z.string().max(max, `Must be ${max} characters or fewer.`).nullable(),
  );
}

function optionalMatching(max: number, pattern: RegExp, message: string) {
  return z.preprocess(
    (v) => blankToUndefined(v) ?? null,
    z.string().max(max, `Must be ${max} characters or fewer.`).regex(pattern, message).nullable(),
  );
}

/** The fields of the `update_my_profile` whitelist, as an admin edits them. */
export const personalDetailsSchema = z.object({
  preferredName: optionalText(120),
  phone: optionalText(40),
  dateOfBirth: z.preprocess((v) => blankToUndefined(v) ?? null, isoDate("Enter a valid date.").nullable()),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(120),
  stateRegion: optionalText(120),
  postcode: optionalText(20),
  country: optionalMatching(2, /^[A-Z]{2}$/, "Use a two-letter country code such as AU."),
  linkedinUrl: optionalMatching(500, /^https?:\/\//, "Enter a valid web address, including https://"),
  portfolioUrl: optionalMatching(500, /^https?:\/\//, "Enter a valid web address, including https://"),
});

export type PersonalDetails = z.output<typeof personalDetailsSchema>;

export const PERSONAL_DETAIL_COLUMNS = {
  preferredName: "preferred_name",
  phone: "phone",
  dateOfBirth: "date_of_birth",
  addressLine1: "address_line1",
  addressLine2: "address_line2",
  city: "city",
  stateRegion: "state_region",
  postcode: "postcode",
  country: "country",
  linkedinUrl: "linkedin_url",
  portfolioUrl: "portfolio_url",
} as const satisfies Record<keyof PersonalDetails, string>;

type PersonalDetailColumn = (typeof PERSONAL_DETAIL_COLUMNS)[keyof typeof PERSONAL_DETAIL_COLUMNS];

/**
 * An employees update holding only the fields that were submitted: a missing key is
 * left alone, a blank one becomes null. Values that aren't strings count as missing.
 */
export function personalDetailsPatch(
  submitted: Record<string, unknown>,
):
  | { success: true; patch: Partial<Record<PersonalDetailColumn, string | null>> }
  | { success: false; error: z.ZodError } {
  const keys = (Object.keys(PERSONAL_DETAIL_COLUMNS) as (keyof PersonalDetails)[]).filter(
    (k) => typeof submitted[k] === "string",
  );
  const parsed = personalDetailsSchema.partial().safeParse(Object.fromEntries(keys.map((k) => [k, submitted[k]])));
  if (!parsed.success) return { success: false, error: parsed.error };
  const patch: Partial<Record<PersonalDetailColumn, string | null>> = {};
  for (const k of keys) patch[PERSONAL_DETAIL_COLUMNS[k]] = parsed.data[k] ?? null;
  return { success: true, patch };
}

export const BUSINESS_STATUSES = ["individual", "registered_business"] as const;
export const PAYMENT_METHODS = ["bank_transfer", "wise", "other"] as const;
export const BUSINESS_STATUS_LABELS: Record<(typeof BUSINESS_STATUSES)[number], string> = {
  individual: "Individual",
  registered_business: "Registered business",
};
export const PAYMENT_METHOD_LABELS: Record<(typeof PAYMENT_METHODS)[number], string> = {
  bank_transfer: "Bank transfer",
  wise: "Wise",
  other: "Other",
};

/** One "Label: value" per line; identifiers are typed by an admin and never generated. */
export function parseTaxIdentifiers(text: string): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const i = line.indexOf(":");
    const label = line.slice(0, i).trim();
    const value = line.slice(i + 1).trim();
    if (i < 1 || !label || !value || label.length > 60 || value.length > 100) return null;
    out[label] = value;
  }
  return out;
}

const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((v) => blankToUndefined(v) ?? null, z.enum(values).nullable());

/** Contractor-only profile fields; a blank one is stored as null. */
export const contractorDetailsSchema = z.object({
  legalName: optionalText(200),
  taxResidency: optionalMatching(2, /^[A-Z]{2}$/, "Use a two-letter country code such as BD."),
  businessStatus: optionalEnum(BUSINESS_STATUSES),
  businessName: optionalText(200),
  taxIdentifiers: z
    .preprocess((v) => (typeof v === "string" ? v : ""), z.string())
    .transform((v, ctx) => {
      const parsed = parseTaxIdentifiers(v);
      if (!parsed) ctx.addIssue({ code: "custom", message: "Use one “Label: value” per line." });
      return parsed ?? {};
    }),
  serviceTitle: optionalText(200),
  serviceScope: optionalText(2000),
  agreementReference: optionalText(200),
  preferredPaymentMethod: optionalEnum(PAYMENT_METHODS),
});
export type ContractorDetails = z.output<typeof contractorDetailsSchema>;

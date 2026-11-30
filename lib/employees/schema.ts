import { z } from "zod";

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

const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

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
});

export type NewEmployeeInput = z.input<typeof newEmployeeSchema>;
export type NewEmployee = z.output<typeof newEmployeeSchema>;

export const employmentDetailsSchema = z
  .object({
    jobTitle,
    departmentId,
    employmentType: z.enum(EMPLOYMENT_TYPES, "Choose an employment type."),
    startDate,
    endDate: z.preprocess(blankToUndefined, isoDate("Enter a valid end date.").optional()),
    weeklyHours: numberField("Enter the weekly hours.")
      .pipe(z.number().min(0, "Must be between 0 and 168.").max(168, "Must be between 0 and 168."))
      .refine(twoDecimals, "Use at most two decimal places."),
    compensationAmount: numberField("Enter the compensation amount.")
      .pipe(z.number().min(0, "Must be 0 or more.").max(9_999_999_999.99, "That amount is too large."))
      .refine(twoDecimals, "Use at most two decimal places."),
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

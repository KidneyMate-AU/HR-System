import { z } from "zod";

export const FEE_METHOD_LABELS = {
  proportional_monthly: "Proportional monthly fee",
  fixed_monthly: "Fixed monthly fee",
  hourly: "Hourly service fee",
} as const;
export const TARGET_BASIS_LABELS = {
  fixed: "Fixed monthly target",
  calendar: "Calendar (weekly × weekdays ÷ 5)",
  agreed: "Agreed per month",
} as const;
export const ADDITIONAL_POLICY_LABELS = {
  standard_rate: "Standard rate",
  separate_rate: "Separate rate",
  included: "Included in the fee",
  requires_approval: "Requires approval",
} as const;

const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

// Decimals stay strings end to end; SQL does the arithmetic. "" means not set.
const decimal = (intDigits: number, scale: number) =>
  z
    .string()
    .trim()
    .regex(new RegExp(`^(\\d{1,${intDigits}}(\\.\\d{1,${scale}})?)?$`), `Use a number with up to ${scale} decimals.`)
    .refine((v) => v === "" || /[1-9]/.test(v), "Must be more than zero.")
    .transform((v) => v || null);
const money = decimal(12, 2);
const rate = decimal(8, 4);
const reason = z.string().trim().min(5, "Give a reason (5–500 characters).").max(500, "Must be 500 characters or fewer.");

export const feeTermsSchema = z
  .object({
    employeeId: z.uuid(),
    effectiveFrom: z.iso.date("Choose the date these terms start."),
    method: z.enum(keys(FEE_METHOD_LABELS)),
    monthlyFee: money,
    hourlyRate: rate,
    currency: z.string().trim().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code, e.g. BDT."),
    weeklyTargetHours: rate,
    monthlyTargetHours: rate,
    targetBasis: z.enum(keys(TARGET_BASIS_LABELS)),
    additionalHoursPolicy: z.enum(keys(ADDITIONAL_POLICY_LABELS)),
    additionalRate: rate,
    reimbursementsAllowed: z.boolean(),
    paymentTermsDays: z
      .string()
      .trim()
      .regex(/^\d{0,3}$/, "Use whole days.")
      .transform((v) => (v === "" ? null : Number(v)))
      .refine((v) => v === null || v <= 365, "Use 0–365 days."),
    reason,
    agreementId: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
  })
  // Same rules as the service_fee_terms checks.
  .superRefine((v, ctx) => {
    const need = (ok: unknown, path: string, message: string) => {
      if (!ok) ctx.addIssue({ code: "custom", path: [path], message });
    };
    if (v.method !== "hourly") need(v.monthlyFee, "monthlyFee", "Enter the monthly fee.");
    if (v.method === "hourly") need(v.hourlyRate, "hourlyRate", "Enter the hourly rate.");
    if (v.additionalHoursPolicy === "separate_rate") need(v.additionalRate, "additionalRate", "Enter the additional-hours rate.");
    if (v.method === "proportional_monthly" && v.targetBasis === "calendar")
      need(v.weeklyTargetHours, "weeklyTargetHours", "A calendar target needs weekly hours.");
    if (v.method === "proportional_monthly" && v.targetBasis !== "calendar")
      need(v.monthlyTargetHours, "monthlyTargetHours", "A proportional fee needs monthly target hours.");
  });
export type FeeTerms = z.output<typeof feeTermsSchema>;

export const monthTargetSchema = z.object({
  employeeId: z.uuid(),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month.")
    .transform((v) => `${v}-01`),
  targetHours: rate.refine((v) => v !== null, "Enter the target hours."),
  reason,
});

/** Formats a SQL numeric string without parsing it to a float: only the integer part is grouped. */
export function formatMoney(amount: string, currency: string): string {
  const negative = amount.startsWith("-");
  const [int, frac = ""] = (negative ? amount.slice(1) : amount).split(".");
  const grouped = new Intl.NumberFormat("en-US").format(BigInt(int || "0"));
  return `${negative ? "-" : ""}${currency} ${grouped}.${frac.padEnd(2, "0")}`;
}

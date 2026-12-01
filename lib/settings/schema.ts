import { z } from "zod";
import { SUPPORTED_TIMEZONES } from "@/lib/time/zones";
import { HEX_COLOUR } from "@/lib/validation";

const TZ_IDS = SUPPORTED_TIMEZONES.map((z) => z.id) as [string, ...string[]];

const optionalText = z.string().trim().max(200, "Must be 200 characters or fewer.").optional();

export const organisationSchema = z.object({
  orgName: z
    .string()
    .trim()
    .min(1, "Enter the organisation name.")
    .max(120, "Must be 120 characters or fewer."),
  legalName: optionalText,
  abn: optionalText,
  companyAddress: optionalText,
  companyPhone: optionalText,
  signatoryName: optionalText,
  signatoryTitle: optionalText,
  companyEmail: z
    .union([z.literal(""), z.string().trim().max(200).email("Enter a valid email address.")])
    .optional(),
  website: z
    .union([
      z.literal(""),
      z
        .string()
        .trim()
        .max(200, "Must be 200 characters or fewer.")
        .refine((v) => {
          try {
            const u = new URL(v);
            return u.protocol === "http:" || u.protocol === "https:";
          } catch {
            return false;
          }
        }, "Enter a valid web address, including https://"),
    ])
    .optional(),
  brandAccent: z.string().regex(HEX_COLOUR, "Use a hex colour such as #0F6E7A."),
  reportingTz: z.enum(TZ_IDS, "Choose a supported time zone."),
});

export type OrganisationInput = z.infer<typeof organisationSchema>;

export const departmentNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a department name.")
  .max(60, "Must be 60 characters or fewer.");

/** Arguments of the department rename/archive actions, which are called with plain values. */
export const departmentIdSchema = z.uuid();
export const departmentArchivedSchema = z.boolean();

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optText = (max: number) => z.preprocess(blank, z.string().trim().max(max, `Must be ${max} characters or fewer.`).optional());

/** Legal entity & billing: the fields invoices and agreements are issued from. */
export const legalEntitySchema = z.object({
  legalName: optText(200),
  abn: optText(40),
  acn: optText(40),
  companyAddress: optText(500),
  registeredCountry: z.preprocess(blank, z.string().regex(/^[A-Z]{2}$/, "Use a two-letter country code such as AU.").optional()),
  signatoryName: optText(120),
  signatoryTitle: optText(120),
  gstStatus: z.enum(["unknown", "registered", "not_registered"]),
  billingEmail: z.preprocess(blank, z.string().trim().max(200).email("Enter a valid email address.").optional()),
  reportingCurrency: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code such as AUD."),
  defaultPaymentTermsDays: z.coerce.number().int("Whole days only.").min(0, "Must be 0 to 120.").max(120, "Must be 0 to 120."),
  invoiceNumberPattern: z.string().trim().min(1, "Enter a pattern.").max(100, "Must be 100 characters or fewer.")
    .refine((v) => ["{contractorCode}", "{YYYY}", "{MM}"].every((t) => v.includes(t)) && /\{seq:\d+\}/.test(v),
      "The pattern must include {contractorCode}, {YYYY}, {MM} and a {seq:N} counter, e.g. KM-{contractorCode}-{YYYY}-{MM}-{seq:3}."),
  invoiceRequestOpensDaysBefore: z.coerce.number().int("Whole days only.").min(0, "Must be 0 to 10.").max(10, "Must be 0 to 10."),
});
export type LegalEntityInput = z.input<typeof legalEntitySchema>;

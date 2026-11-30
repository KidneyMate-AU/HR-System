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

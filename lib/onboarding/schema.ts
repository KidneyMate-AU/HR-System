import { z } from "zod";

/** Alpha-2 codes offered at onboarding; Australia and Bangladesh come first. */
export const COUNTRY_OPTIONS = [
  { code: "AU", name: "Australia" },
  { code: "BD", name: "Bangladesh" },
  { code: "BR", name: "Brazil" },
  { code: "CA", name: "Canada" },
  { code: "CN", name: "China" },
  { code: "EG", name: "Egypt" },
  { code: "FR", name: "France" },
  { code: "DE", name: "Germany" },
  { code: "HK", name: "Hong Kong" },
  { code: "IN", name: "India" },
  { code: "ID", name: "Indonesia" },
  { code: "IE", name: "Ireland" },
  { code: "IT", name: "Italy" },
  { code: "JP", name: "Japan" },
  { code: "KE", name: "Kenya" },
  { code: "MY", name: "Malaysia" },
  { code: "MV", name: "Maldives" },
  { code: "NP", name: "Nepal" },
  { code: "NL", name: "Netherlands" },
  { code: "NZ", name: "New Zealand" },
  { code: "NG", name: "Nigeria" },
  { code: "PK", name: "Pakistan" },
  { code: "PH", name: "Philippines" },
  { code: "SA", name: "Saudi Arabia" },
  { code: "SG", name: "Singapore" },
  { code: "ZA", name: "South Africa" },
  { code: "KR", name: "South Korea" },
  { code: "LK", name: "Sri Lanka" },
  { code: "ES", name: "Spain" },
  { code: "SE", name: "Sweden" },
  { code: "CH", name: "Switzerland" },
  { code: "TH", name: "Thailand" },
  { code: "TR", name: "Türkiye" },
  { code: "AE", name: "United Arab Emirates" },
  { code: "GB", name: "United Kingdom" },
  { code: "US", name: "United States" },
  { code: "VN", name: "Vietnam" },
] as const;

const COUNTRY_CODES = COUNTRY_OPTIONS.map((c) => c.code) as readonly string[];

const trimmed = (v: unknown) => (typeof v === "string" ? v.trim() : v);
const blankToNull = (v: unknown) => {
  const t = trimmed(v);
  return t === "" || t === undefined ? null : t;
};

function optional(max: number) {
  return z.preprocess(blankToNull, z.string().max(max, `Must be ${max} characters or fewer.`).nullable());
}

function optionalUrl() {
  return z.preprocess(
    blankToNull,
    z
      .string()
      .max(500, "Must be 500 characters or fewer.")
      .regex(/^https?:\/\/\S+$/, "Enter a valid web address, including https://")
      .nullable(),
  );
}

function required(max: number, message: string) {
  return z.preprocess(
    trimmed,
    z.string(message).min(1, message).max(max, `Must be ${max} characters or fewer.`),
  );
}

/** The date `years` before today (UTC), as YYYY-MM-DD. */
function yearsAgo(years: number, today: Date): string {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

const dateOfBirth = z.preprocess(
  trimmed,
  z
    .string("Enter your date of birth.")
    .min(1, "Enter your date of birth.")
    .pipe(z.iso.date("Enter a valid date."))
    .superRefine((value, ctx) => {
      const today = new Date();
      if (value > yearsAgo(15, today) || value < yearsAgo(100, today)) {
        ctx.addIssue({ code: "custom", message: "Enter a valid date of birth (age 15 to 100)." });
      }
    }),
);

export const onboardingPersonalSchema = z.object({
  preferredName: optional(60),
  phone: z.preprocess(
    trimmed,
    z
      .string("Enter your phone number.")
      .min(1, "Enter your phone number.")
      .regex(/^[+\d][\d ]{5,18}[\d]$/, "Enter 7 to 20 characters: digits, spaces and an optional leading +."),
  ),
  dateOfBirth,
  addressLine1: required(120, "Enter your address."),
  addressLine2: optional(120),
  city: required(80, "Enter your city or suburb."),
  stateRegion: optional(80),
  postcode: optional(12),
  country: z.preprocess(
    trimmed,
    z
      .string("Choose your country.")
      .refine((c) => COUNTRY_CODES.includes(c), "Choose your country."),
  ),
  linkedinUrl: optionalUrl(),
  portfolioUrl: optionalUrl(),
});

export type OnboardingValues = {
  preferredName: string;
  phone: string;
  dateOfBirth: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  stateRegion: string;
  postcode: string;
  country: string;
  linkedinUrl: string;
  portfolioUrl: string;
};

/** Form field to draft key. The keys match the database's editable-profile whitelist exactly. */
const DRAFT_KEY_OF = {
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
} as const satisfies Record<keyof OnboardingValues, string>;

export const DRAFT_KEYS = Object.values(DRAFT_KEY_OF);
export type DraftKey = (typeof DRAFT_KEYS)[number];
export type OnboardingDraft = Record<DraftKey, string | null>;

const FIELDS = Object.keys(DRAFT_KEY_OF) as (keyof OnboardingValues)[];

export const EMPTY_VALUES: OnboardingValues = Object.fromEntries(FIELDS.map((f) => [f, ""])) as OnboardingValues;

/** Form values to the draft the RPC stores: trimmed, and a blank value is null. */
export function toDraft(values: OnboardingValues): OnboardingDraft {
  return Object.fromEntries(
    FIELDS.map((f) => {
      const v = typeof values[f] === "string" ? values[f].trim() : "";
      return [DRAFT_KEY_OF[f], v === "" ? null : v];
    }),
  ) as OnboardingDraft;
}

/** The draft that mirrors a profile row: the whitelisted columns, an unset one as null. */
export function draftFromProfile(profile: Partial<Record<DraftKey, string | null>>): OnboardingDraft {
  return Object.fromEntries(DRAFT_KEYS.map((k) => [k, profile[k] ?? null])) as OnboardingDraft;
}

/** A stored draft (any JSON) back to form values; anything missing or not a string is blank. */
export function fromDraft(json: unknown): OnboardingValues {
  const src = typeof json === "object" && json !== null && !Array.isArray(json) ? (json as Record<string, unknown>) : {};
  return Object.fromEntries(
    FIELDS.map((f) => {
      const v = src[DRAFT_KEY_OF[f]];
      return [f, typeof v === "string" ? v : ""];
    }),
  ) as OnboardingValues;
}

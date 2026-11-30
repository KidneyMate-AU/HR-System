import { describe, expect, it } from "vitest";
import {
  COUNTRY_OPTIONS,
  DRAFT_KEYS,
  fromDraft,
  onboardingPersonalSchema,
  toDraft,
  type OnboardingValues,
} from "@/lib/onboarding/schema";

function dobYearsAgo(years: number, extraDays = 0): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - extraDays);
  return d.toISOString().slice(0, 10);
}

const valid: OnboardingValues = {
  preferredName: "Sam",
  phone: "+61 400 123 456",
  dateOfBirth: "1990-05-17",
  addressLine1: "1 Example St",
  addressLine2: "",
  city: "Sydney",
  stateRegion: "NSW",
  postcode: "2000",
  country: "AU",
  linkedinUrl: "https://linkedin.com/in/sam",
  portfolioUrl: "",
};

describe("onboardingPersonalSchema", () => {
  it("accepts a complete form and turns blank optional fields into null", () => {
    const parsed = onboardingPersonalSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({ phone: "+61 400 123 456", addressLine2: null, portfolioUrl: null });
  });

  it("accepts only the required fields", () => {
    const parsed = onboardingPersonalSchema.safeParse({
      phone: "0400123456",
      dateOfBirth: "1990-05-17",
      addressLine1: "1 Example St",
      city: "Dhaka",
      country: "BD",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects a bad phone", () => {
    const parsed = onboardingPersonalSchema.safeParse({ ...valid, phone: "abc" });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(["phone"]);
    expect(onboardingPersonalSchema.safeParse({ ...valid, phone: "12345" }).success).toBe(false);
  });

  it("rejects missing required fields", () => {
    for (const key of ["phone", "dateOfBirth", "addressLine1", "city", "country"] as const) {
      expect(onboardingPersonalSchema.safeParse({ ...valid, [key]: "  " }).success, key).toBe(false);
    }
  });

  it("limits age to 15 through 100", () => {
    expect(onboardingPersonalSchema.safeParse({ ...valid, dateOfBirth: dobYearsAgo(10) }).success).toBe(false);
    expect(onboardingPersonalSchema.safeParse({ ...valid, dateOfBirth: dobYearsAgo(15, -1) }).success).toBe(false);
    expect(onboardingPersonalSchema.safeParse({ ...valid, dateOfBirth: dobYearsAgo(15) }).success).toBe(true);
    expect(onboardingPersonalSchema.safeParse({ ...valid, dateOfBirth: dobYearsAgo(101) }).success).toBe(false);
    expect(onboardingPersonalSchema.safeParse({ ...valid, dateOfBirth: dobYearsAgo(100) }).success).toBe(true);
    expect(onboardingPersonalSchema.safeParse({ ...valid, dateOfBirth: "not-a-date" }).success).toBe(false);
  });

  it("requires http or https URLs", () => {
    expect(onboardingPersonalSchema.safeParse({ ...valid, linkedinUrl: "ftp://x" }).success).toBe(false);
    expect(onboardingPersonalSchema.safeParse({ ...valid, portfolioUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(onboardingPersonalSchema.safeParse({ ...valid, portfolioUrl: "http://example.com" }).success).toBe(true);
  });

  it("requires a country from the options, AU and BD first", () => {
    expect(COUNTRY_OPTIONS.slice(0, 2).map((c) => c.code)).toEqual(["AU", "BD"]);
    expect(onboardingPersonalSchema.safeParse({ ...valid, country: "ZZ" }).success).toBe(false);
    expect(onboardingPersonalSchema.safeParse({ ...valid, country: "au" }).success).toBe(false);
  });

  it("enforces maximum lengths", () => {
    expect(onboardingPersonalSchema.safeParse({ ...valid, preferredName: "x".repeat(61) }).success).toBe(false);
    expect(onboardingPersonalSchema.safeParse({ ...valid, postcode: "1".repeat(13) }).success).toBe(false);
    expect(onboardingPersonalSchema.safeParse({ ...valid, addressLine1: "x".repeat(121) }).success).toBe(false);
    expect(onboardingPersonalSchema.safeParse({ ...valid, city: "x".repeat(81) }).success).toBe(false);
  });
});

describe("draft mappers", () => {
  it("uses snake_case keys that match the database whitelist", () => {
    expect([...DRAFT_KEYS].sort()).toEqual(
      [
        "preferred_name", "phone", "date_of_birth", "address_line1", "address_line2", "city",
        "state_region", "postcode", "country", "linkedin_url", "portfolio_url",
      ].sort(),
    );
    expect(Object.keys(toDraft(valid)).sort()).toEqual([...DRAFT_KEYS].sort());
  });

  it("sends blank values as null and trims the rest", () => {
    const draft = toDraft({ ...valid, addressLine2: "   ", city: " Sydney " });
    expect(draft.address_line2).toBeNull();
    expect(draft.portfolio_url).toBeNull();
    expect(draft.city).toBe("Sydney");
  });

  it("round-trips: fromDraft(toDraft(x)) equals x", () => {
    expect(fromDraft(toDraft(valid))).toEqual(valid);
  });

  it("reads a missing, empty or malformed draft as blank fields", () => {
    const blank = fromDraft(null);
    expect(Object.values(blank).every((v) => v === "")).toBe(true);
    expect(fromDraft({ phone: 5, city: "Perth", nonsense: "x" })).toEqual({ ...blank, city: "Perth" });
    expect(fromDraft("text")).toEqual(blank);
  });
});

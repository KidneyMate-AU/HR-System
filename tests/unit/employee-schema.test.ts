import { describe, expect, it } from "vitest";
import {
  employmentDetailsSchema,
  newEmployeeSchema,
  parseTaxIdentifiers,
  personalDetailsPatch,
  personalDetailsSchema,
} from "@/lib/employees/schema";
import {
  COMPENSATION_PERIOD_LABELS,
  DOCUMENT_TYPE_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  STATUS_LABELS,
} from "@/lib/employees/labels";

const fixture = {
  fullName: "  Test Person ",
  email: " Test.Person@KidneyMate.test ",
  employeeCode: "emp-001",
  jobTitle: "Nurse",
  departmentId: "0b5f8a52-0d3c-4c47-9a53-2f0e3c9b5d11",
  startDate: "2026-12-01",
};

const details = {
  jobTitle: "Nurse",
  departmentId: "0b5f8a52-0d3c-4c47-9a53-2f0e3c9b5d11",
  employmentType: "full_time",
  startDate: "2026-12-01",
  weeklyHours: "38",
  compensationAmount: "85000.50",
  compensationCurrency: "AUD",
  compensationPeriod: "annual",
  probationMonths: "6",
};

describe("newEmployeeSchema", () => {
  it("accepts the fixture and normalises it", () => {
    const parsed = newEmployeeSchema.safeParse(fixture);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual({
      fullName: "Test Person",
      email: "test.person@kidneymate.test",
      employeeCode: "EMP-001",
      jobTitle: "Nurse",
      departmentId: fixture.departmentId,
      startDate: "2026-12-01",
      engagementType: "employee",
    });
  });
  it("rejects an employee code with a space", () => {
    expect(newEmployeeSchema.safeParse({ ...fixture, employeeCode: "emp 1" }).success).toBe(false);
  });
  it("rejects a one-character name", () => {
    expect(newEmployeeSchema.safeParse({ ...fixture, fullName: "A" }).success).toBe(false);
  });
  it("rejects a bad email, department id and start date", () => {
    expect(newEmployeeSchema.safeParse({ ...fixture, email: "nope" }).success).toBe(false);
    expect(newEmployeeSchema.safeParse({ ...fixture, departmentId: "x" }).success).toBe(false);
    expect(newEmployeeSchema.safeParse({ ...fixture, startDate: "2026-13-40" }).success).toBe(false);
  });
});

describe("employmentDetailsSchema", () => {
  it("accepts valid details and coerces numbers", () => {
    const parsed = employmentDetailsSchema.safeParse(details);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({ weeklyHours: 38, compensationAmount: 85000.5, probationMonths: 6 });
    expect(parsed.data?.endDate).toBeUndefined();
  });
  it("treats a blank end date as absent", () => {
    expect(employmentDetailsSchema.safeParse({ ...details, endDate: "" }).data?.endDate).toBeUndefined();
  });
  it("rejects an end date before the start date", () => {
    const parsed = employmentDetailsSchema.safeParse({ ...details, endDate: "2026-11-30" });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(["endDate"]);
  });
  it("accepts an end date on the start date", () => {
    expect(employmentDetailsSchema.safeParse({ ...details, endDate: "2026-12-01" }).success).toBe(true);
  });
  it("rejects 200 weekly hours", () => {
    expect(employmentDetailsSchema.safeParse({ ...details, weeklyHours: "200" }).success).toBe(false);
  });
  it("rejects a lower-case currency", () => {
    expect(employmentDetailsSchema.safeParse({ ...details, compensationCurrency: "aud" }).success).toBe(false);
  });
  it("rejects negative pay, more than two decimals, and out-of-range probation", () => {
    expect(employmentDetailsSchema.safeParse({ ...details, compensationAmount: "-1" }).success).toBe(false);
    expect(employmentDetailsSchema.safeParse({ ...details, compensationAmount: "1.005" }).success).toBe(false);
    expect(employmentDetailsSchema.safeParse({ ...details, probationMonths: "25" }).success).toBe(false);
    expect(employmentDetailsSchema.safeParse({ ...details, probationMonths: "1.5" }).success).toBe(false);
  });
  it("accepts large two-decimal amounts exactly, and numbers as well as strings", () => {
    const parsed = employmentDetailsSchema.safeParse({ ...details, compensationAmount: "1234567890.12" });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.compensationAmount).toBe(1234567890.12);
    expect(employmentDetailsSchema.safeParse({ ...details, compensationAmount: "0.29" }).success).toBe(true);
    expect(employmentDetailsSchema.safeParse({ ...details, weeklyHours: 37.5 }).success).toBe(true);
    expect(employmentDetailsSchema.safeParse({ ...details, weeklyHours: "" }).success).toBe(false);
    expect(employmentDetailsSchema.safeParse({ ...details, weeklyHours: "1e2" }).success).toBe(false);
  });
  it("rejects unknown employment types and periods", () => {
    expect(employmentDetailsSchema.safeParse({ ...details, employmentType: "temp" }).success).toBe(false);
    expect(employmentDetailsSchema.safeParse({ ...details, compensationPeriod: "weekly" }).success).toBe(false);
  });
});

describe("personalDetailsSchema", () => {
  it("turns blanks into null", () => {
    const parsed = personalDetailsSchema.safeParse({ phone: "  ", city: " Dhaka " });
    expect(parsed.data).toMatchObject({ phone: null, city: "Dhaka", linkedinUrl: null, country: null });
  });
  it("checks URLs, country codes and dates", () => {
    expect(personalDetailsSchema.safeParse({ linkedinUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(personalDetailsSchema.safeParse({ country: "au" }).success).toBe(false);
    expect(personalDetailsSchema.safeParse({ dateOfBirth: "1990-02-30" }).success).toBe(false);
    expect(
      personalDetailsSchema.safeParse({ linkedinUrl: "https://linkedin.com/in/x", country: "AU", dateOfBirth: "1990-02-28" })
        .success,
    ).toBe(true);
  });
});

describe("personalDetailsPatch", () => {
  it("writes only submitted keys; blanks become null, missing keys are left out", () => {
    const res = personalDetailsPatch({ phone: " 0400 ", city: "", country: undefined, bogus: "x" });
    expect(res).toEqual({ success: true, patch: { phone: "0400", city: null } });
  });
  it("rejects invalid submitted values", () => {
    expect(personalDetailsPatch({ portfolioUrl: "ftp://x" }).success).toBe(false);
  });
});

describe("labels", () => {
  it("uses the exact status and employment type labels", () => {
    expect(STATUS_LABELS).toEqual({
      invited: "Invited",
      onboarding: "Onboarding",
      active: "Active",
      suspended: "Suspended",
      archived: "Archived",
    });
    expect(EMPLOYMENT_TYPE_LABELS).toEqual({
      full_time: "Full-time",
      part_time: "Part-time",
      casual: "Casual",
      contractor: "Contractor",
      intern: "Intern",
    });
    expect(Object.keys(COMPENSATION_PERIOD_LABELS)).toEqual(["hourly", "monthly", "annual"]);
    expect(Object.keys(DOCUMENT_TYPE_LABELS)).toEqual([
      "resume",
      "offer_letter",
      "employment_agreement",
      "contractor_agreement",
      "nda",
      "identification",
      "other",
      "signed_agreement",
      "invoice",
      "service_statement",
      "payment_confirmation",
      "transfer_receipt",
      "compliance_evidence",
      "reimbursement_receipt",
    ]);
  });
});

describe("parseTaxIdentifiers", () => {
  it("parses Label: value lines and keeps colons in values", () => {
    expect(parseTaxIdentifiers("TIN: 123\n\nVAT: A:B")).toEqual({ TIN: "123", VAT: "A:B" });
    expect(parseTaxIdentifiers("")).toEqual({});
  });
  it("rejects lines without a label or value", () => {
    expect(parseTaxIdentifiers("just text")).toBeNull();
    expect(parseTaxIdentifiers("TIN:")).toBeNull();
    expect(parseTaxIdentifiers(": 5")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  departmentArchivedSchema,
  departmentIdSchema,
  departmentNameSchema,
  legalEntitySchema,
  organisationSchema,
} from "@/lib/settings/schema";
import { fieldErrorsOf } from "@/lib/validation";

const base = { orgName: "KidneyMate", brandAccent: "#0F6E7A", reportingTz: "Asia/Dhaka" };

describe("organisationSchema", () => {
  it("accepts a valid accent", () => {
    expect(organisationSchema.safeParse(base).success).toBe(true);
  });
  it.each(["red;}body{display:none", "#FFF", "#GGGGGG"])("rejects accent %s", (brandAccent) => {
    expect(organisationSchema.safeParse({ ...base, brandAccent }).success).toBe(false);
  });
  it("rejects unsupported time zones", () => {
    expect(organisationSchema.safeParse({ ...base, reportingTz: "UTC" }).success).toBe(false);
  });
  it("requires an org name of at most 120 chars", () => {
    expect(organisationSchema.safeParse({ ...base, orgName: "" }).success).toBe(false);
    expect(organisationSchema.safeParse({ ...base, orgName: "x".repeat(121) }).success).toBe(false);
  });
  it("validates optional email and website, allowing blanks", () => {
    expect(organisationSchema.safeParse({ ...base, companyEmail: "", website: "" }).success).toBe(true);
    expect(organisationSchema.safeParse({ ...base, companyEmail: "nope" }).success).toBe(false);
    expect(organisationSchema.safeParse({ ...base, website: "javascript:alert(1)" }).success).toBe(false);
    expect(organisationSchema.safeParse({ ...base, website: "https://kidneymate.com" }).success).toBe(true);
  });
  it("caps optional text at 200 chars", () => {
    expect(organisationSchema.safeParse({ ...base, legalName: "x".repeat(201) }).success).toBe(false);
  });
});

describe("departmentNameSchema", () => {
  it("trims", () => {
    expect(departmentNameSchema.parse("  Finance  ")).toBe("Finance");
  });
  it("rejects empty, whitespace-only and over-long", () => {
    expect(departmentNameSchema.safeParse("").success).toBe(false);
    expect(departmentNameSchema.safeParse("   ").success).toBe(false);
    expect(departmentNameSchema.safeParse("x".repeat(61)).success).toBe(false);
  });
});

describe("department action arguments", () => {
  it("accepts a uuid id and a boolean archived flag", () => {
    expect(departmentIdSchema.safeParse("3f2b8a4e-5c1d-4e7a-9b6f-0a1c2d3e4f50").success).toBe(true);
    expect(departmentArchivedSchema.safeParse(true).success).toBe(true);
    expect(departmentArchivedSchema.safeParse(false).success).toBe(true);
  });
  it.each([["not-a-uuid"], [""], [42], [null], ["' or 1=1 --"]])("rejects id %j", (id) => {
    expect(departmentIdSchema.safeParse(id).success).toBe(false);
  });
  it.each([["true"], [1], [null], [undefined]])("rejects archived %j", (archived) => {
    expect(departmentArchivedSchema.safeParse(archived).success).toBe(false);
  });
});

describe("fieldErrorsOf", () => {
  it("keeps the first message per top-level field", () => {
    const result = organisationSchema.safeParse({ orgName: "", brandAccent: "nope", reportingTz: "UTC" });
    expect(result.success).toBe(false);
    if (result.success) return;
    const errors = fieldErrorsOf(result.error);
    expect(Object.keys(errors).sort()).toEqual(["brandAccent", "orgName", "reportingTz"]);
    expect(errors.orgName).toBe("Enter the organisation name.");
  });
});

describe("invoiceNumberPattern", () => {
  const ok = (v: string) => legalEntitySchema.shape.invoiceNumberPattern.safeParse(v).success;
  it("needs the contractor code, year, month and a sequence", () => {
    expect(ok("KM-{contractorCode}-{YYYY}-{MM}-{seq:3}")).toBe(true);
    expect(ok("KM-{YYYY}-{MM}-{seq:3}")).toBe(false);
    expect(ok("KM-{contractorCode}-{YYYY}-{MM}")).toBe(false);
  });
});

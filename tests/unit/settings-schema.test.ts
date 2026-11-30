import { describe, expect, it } from "vitest";
import { departmentNameSchema, organisationSchema } from "@/lib/settings/schema";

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

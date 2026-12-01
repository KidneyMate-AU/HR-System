import { describe, expect, it } from "vitest";
import { feeTermsSchema, formatMoney } from "@/lib/finance/fees";

describe("formatMoney", () => {
  it("groups the integer part and keeps the SQL scale", () => {
    expect(formatMoney("23437.50", "BDT")).toBe("BDT 23,437.50");
    expect(formatMoney("1250000.00", "BDT")).toBe("BDT 1,250,000.00");
    expect(formatMoney("156.2500", "BDT")).toBe("BDT 156.2500");
  });
  it("never goes through a float", () => {
    expect(formatMoney("0.10", "AUD")).toBe("AUD 0.10");
    expect(formatMoney("99999999999999.99", "AUD")).toBe("AUD 99,999,999,999,999.99");
  });
  it("handles whole and negative amounts", () => {
    expect(formatMoney("25000", "BDT")).toBe("BDT 25,000.00");
    expect(formatMoney("-1562.50", "BDT")).toBe("-BDT 1,562.50");
  });
});

const base = {
  employeeId: "6f1c2a8e-1b2c-4d3e-8f4a-5b6c7d8e9f00",
  effectiveFrom: "2026-12-01",
  method: "proportional_monthly",
  monthlyFee: "25000",
  hourlyRate: "",
  currency: "BDT",
  weeklyTargetHours: "40",
  monthlyTargetHours: "160",
  targetBasis: "fixed",
  additionalHoursPolicy: "standard_rate",
  additionalRate: "",
  reimbursementsAllowed: true,
  paymentTermsDays: "14",
  reason: "Initial contract terms",
  agreementId: "",
};

describe("feeTermsSchema", () => {
  it("accepts the development example and keeps decimals as strings", () => {
    const r = feeTermsSchema.parse(base);
    expect(r.monthlyFee).toBe("25000");
    expect(r.hourlyRate).toBeNull();
    expect(r.agreementId).toBeNull();
  });
  it("mirrors the database checks", () => {
    expect(feeTermsSchema.safeParse({ ...base, monthlyFee: "" }).success).toBe(false);
    expect(feeTermsSchema.safeParse({ ...base, method: "hourly", hourlyRate: "" }).success).toBe(false);
    expect(feeTermsSchema.safeParse({ ...base, additionalHoursPolicy: "separate_rate" }).success).toBe(false);
    expect(feeTermsSchema.safeParse({ ...base, monthlyTargetHours: "" }).success).toBe(false);
    expect(feeTermsSchema.safeParse({ ...base, monthlyTargetHours: "", targetBasis: "calendar" }).success).toBe(true);
    expect(feeTermsSchema.safeParse({ ...base, monthlyFee: "1.234" }).success).toBe(false);
    expect(feeTermsSchema.safeParse({ ...base, currency: "bdt" }).success).toBe(false);
    expect(feeTermsSchema.safeParse({ ...base, reason: "x" }).success).toBe(false);
  });
});

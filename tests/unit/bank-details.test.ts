import { describe, expect, it } from "vitest";
process.env.APP_ENCRYPTION_KEY ||= "unit-test-key-" + "x".repeat(32);
import { bankDetailsSchema, openBankDetails, sealBankDetails } from "@/lib/finance/bank-details";

const base = { holderName: "A Person", bankName: "Bank", branch: "Main", accountNumber: "1234567890", swiftBic: "ABCDBDDH", routing: "" };

describe("bank details", () => {
  it("round-trips and reports last4", () => {
    const { ciphertext, last4 } = sealBankDetails(bankDetailsSchema.parse(base));
    expect(last4).toBe("7890");
    expect(ciphertext).not.toContain("1234567890");
    expect(openBankDetails(ciphertext).accountNumber).toBe("1234567890");
  });
  it("normalises spaces in the account number", () => {
    expect(bankDetailsSchema.parse({ ...base, accountNumber: "12 34 56 78" }).accountNumber).toBe("12345678");
  });
  it("rejects short or non-alphanumeric account numbers", () => {
    expect(bankDetailsSchema.safeParse({ ...base, accountNumber: "123" }).success).toBe(false);
    expect(bankDetailsSchema.safeParse({ ...base, accountNumber: "12-345678" }).success).toBe(false);
  });
});

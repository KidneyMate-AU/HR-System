import { describe, expect, it } from "vitest";
import { renderInvoiceNumber, reimbursementSchema } from "@/lib/finance/invoices";
import { INVOICE_NUMBER_FIXTURES } from "../support/invoice-number-fixtures";

describe("renderInvoiceNumber", () => {
  it.each(INVOICE_NUMBER_FIXTURES)("$pattern with seq $seq gives $want", ({ pattern, code, periodEnd, seq, want }) => {
    expect(renderInvoiceNumber(pattern, code, periodEnd, seq)).toBe(want);
  });
});

describe("reimbursementSchema", () => {
  it("keeps the amount as a string and refuses zero or too many decimals", () => {
    expect(reimbursementSchema.parse({ description: " Licence ", amount: "50.5" })).toEqual({ description: "Licence", amount: "50.5" });
    expect(reimbursementSchema.safeParse({ description: "x", amount: "0.00" }).success).toBe(false);
    expect(reimbursementSchema.safeParse({ description: "x", amount: "1.005" }).success).toBe(false);
    expect(reimbursementSchema.safeParse({ description: "", amount: "1" }).success).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { buildFinanceFilename, buildFinancePath } from "@/lib/drive/finance-paths";

const p = { name: "Asha Rahman", code: "KM-0007", period: "2026-12", agreementType: "Independent Contractor Agreement" };

describe("finance paths", () => {
  it("agreements: name, then agreement type", () => {
    expect(buildFinancePath("agreements", p)).toEqual(["Asha Rahman — KM-0007", "Independent Contractor Agreement"]);
  });
  it("finance: year/month/person/category", () => {
    expect(buildFinancePath("invoices", p)).toEqual(["2026", "12", "Asha Rahman — KM-0007", "Invoices"]);
    expect(buildFinancePath("service_hours", p).at(-1)).toBe("Service Hours");
    expect(buildFinancePath("payment_confirmations", p).at(-1)).toBe("Payment Confirmations");
    expect(buildFinancePath("transfer_evidence", p).at(-1)).toBe("Transfer Evidence");
  });
  it("security: person only", () => {
    expect(buildFinancePath("security_access", p)).toEqual(["Asha Rahman — KM-0007"]);
  });
  it("sanitises slashes in names", () => {
    expect(buildFinancePath("invoices", { ...p, name: "A/B\\C" })[2]).toBe("A-B-C — KM-0007");
  });
  it("filename is CODE_YYYY-MM_docref.pdf", () => {
    expect(buildFinanceFilename("KM-0007", "2026-12", "KM-2026-000123")).toBe("KM-0007_2026-12_KM-2026-000123.pdf");
    expect(buildFinanceFilename("KM-0007", "2026-12", "NDA/v2")).toBe("KM-0007_2026-12_NDA-v2.pdf");
  });
});

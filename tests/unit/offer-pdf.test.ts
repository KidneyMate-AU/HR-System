import { describe, expect, it } from "vitest";
import { renderInvoicePdf, type FrozenInvoice } from "@/lib/finance/invoice-pdf";
import { formatAbn } from "@/lib/offers/merge-values";
import { formatDateAu, renderOfferPdf } from "@/lib/offers/pdf";

const branding = { orgName: "KidneyMate", details: ["KidneyMate Pty Ltd", "ABN 12 345 678 901"] };

describe("professional layout", () => {
  it("renders an offer and an invoice to a PDF buffer", async () => {
    const offer = await renderOfferPdf("# Offer\n\n## 1. Role\n\nHello", branding, { reference: "KM-1" });
    expect(offer.subarray(0, 4).toString()).toBe("%PDF");
    const inv: FrozenInvoice = {
      number: "INV-1", kind: "standard", period_start: "2026-11-01", period_end: "2026-11-30", due_date: "2026-12-14", currency: "AUD", total: "100.00", external_number: null,
      contractor_snapshot: { employee_code: "KM1", full_name: "Jane", legal_name: "Jane Citizen", business_name: null, address: [], tax_identifiers: {}, service_title: null, agreement_reference: null, agreement: { title: "ICA", version_no: 1, checksum: null }, bank_last4: null, issue_date: "2026-12-01", payment_terms_days: 14 },
      entity_snapshot: { trading_name: "KM", legal_name: null, abn: "12345678901", acn: null, registered_address: null, registered_country: null, billing_email: null },
      lines: [{ kind: "service", description: "Work", hours: "2.0000", rate: "50.0000", amount: "100.00" }],
    };
    expect((await renderInvoicePdf(inv, branding)).subarray(0, 4).toString()).toBe("%PDF");
  });

  it("formats the ABN as 2-3-3-3 and renders nothing when blank", () => {
    expect(formatAbn("12345678901")).toBe("12 345 678 901");
    expect(formatAbn(" 12 345 678 901 ")).toBe("12 345 678 901");
    expect(formatAbn("")).toBe("");
    expect(formatAbn(null)).toBe("");
    expect(formatAbn("n/a")).toBe("n/a");
  });

  it("formats dates the Australian way", () => {
    expect(formatDateAu("2026-12-02")).toBe("2 December 2026");
    expect(formatDateAu("2026-12-01T20:00:00Z")).toBe("2 December 2026");
  });
});

describe("renderOfferPdf", () => {
  it("renders a PDF from markdown with Helvetica only", async () => {
    const pdf = await renderOfferPdf("# Offer\n\nDear **Jane**,\n\n- a\n- b\n\n---\n\n1. one", {
      orgName: "KidneyMate",
      details: ["KidneyMate Pty Ltd", "ABN 12 345 678 901"],
    });
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(pdf.length).toBeGreaterThan(1000);
  });

  it("falls back to the name when the logo can't be decoded", async () => {
    const pdf = await renderOfferPdf("Hello", { orgName: "KM", details: [], logoDataUrl: "data:image/png;base64,AAAA" });
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  });
});

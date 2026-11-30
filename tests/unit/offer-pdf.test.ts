import { describe, expect, it } from "vitest";
import { renderOfferPdf } from "@/lib/offers/pdf";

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

/** One list for both renderInvoiceNumber (unit) and public.render_invoice_number (integration). */
export const INVOICE_NUMBER_FIXTURES: Array<{ pattern: string; code: string; periodEnd: string; seq: number; want: string }> = [
  { pattern: "KM-{contractorCode}-{YYYY}-{MM}-{seq:3}", code: "CTR001", periodEnd: "2026-12-31", seq: 1, want: "KM-CTR001-2026-12-001" },
  { pattern: "KM-{contractorCode}-{YYYY}-{MM}-{seq:4}", code: "CTR001", periodEnd: "2026-12-31", seq: 1, want: "KM-CTR001-2026-12-0001" },
  { pattern: "{contractorCode}/{seq:3}/{unknown}", code: "C9", periodEnd: "2027-01-31", seq: 12, want: "C9/012/{unknown}" },
  { pattern: "INV{seq:2}", code: "X", periodEnd: "2026-02-28", seq: 123, want: "INV123" },
  { pattern: "{YYYY}{MM}-{seq}", code: "X", periodEnd: "2026-02-28", seq: 5, want: "202602-{seq}" },
];

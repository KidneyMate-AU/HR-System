export type Preset = "month" | "calendar_year" | "au_financial_year" | "custom";
export const PRESET_LABELS: Record<Preset, string> = {
  month: "Month",
  calendar_year: "Calendar year",
  au_financial_year: "Australian financial year (1 Jul – 30 Jun)",
  custom: "Custom range",
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const isIsoDate = (s: string | undefined): s is string => !!s && ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/** Inclusive date range for a preset around `ref` (a YYYY-MM-DD date). Custom needs both ends and from <= to. */
export function resolvePeriod(preset: Preset, ref: string, custom?: { from?: string; to?: string }): { from: string; to: string } {
  if (preset === "custom") {
    if (!isIsoDate(custom?.from) || !isIsoDate(custom?.to) || custom.from > custom.to) throw new Error("Enter a valid date range.");
    return { from: custom.from, to: custom.to };
  }
  if (!isIsoDate(ref)) throw new Error("Invalid date.");
  const [y, m] = ref.split("-").map(Number) as [number, number];
  if (preset === "month") return { from: iso(y, m - 1, 1), to: iso(y, m, 0) };
  if (preset === "calendar_year") return { from: iso(y, 0, 1), to: iso(y, 11, 31) };
  const fy = m >= 7 ? y : y - 1;
  return { from: iso(fy, 6, 1), to: iso(fy + 1, 5, 30) };
}

export const REPORTS = {
  invoices: {
    title: "Invoices",
    rpc: "report_invoices",
    columns: ["number", "employee_code", "contractor", "kind", "status", "period_start", "period_end", "due_date", "currency", "total", "adjustments", "amount_due", "paid", "outstanding"],
  },
  payments: {
    title: "Payments",
    rpc: "report_payments",
    columns: ["confirmation_no", "paid_on", "invoice_number", "employee_code", "contractor", "method", "currency", "amount_sent", "amount_received", "recipient_currency", "aud_debited", "fx_rate", "fees", "fee_currency", "transaction_ref", "verification"],
  },
  service_hours: {
    title: "Service hours",
    rpc: "report_service_hours",
    columns: ["employee_code", "contractor", "month", "currency", "approved_hours", "contracted_fee", "hourly_rate", "statement_total", "source"],
  },
  outstanding: {
    title: "Outstanding",
    rpc: "report_outstanding",
    columns: ["number", "employee_code", "contractor", "period_end", "due_date", "currency", "amount_due", "paid", "outstanding"],
  },
  aud_expenditure: {
    title: "AUD expenditure",
    rpc: "report_aud_expenditure",
    columns: ["confirmation_no", "paid_on", "employee_code", "contractor", "currency", "amount_sent", "aud_debited", "fees", "fee_currency", "implied_rate"],
  },
} as const;
export type ReportKey = keyof typeof REPORTS;
export const isReportKey = (k: string): k is ReportKey => Object.hasOwn(REPORTS, k);

// Pure naming for restricted finance folders. No financial amounts ever appear here.
export const DESTINATIONS = ["agreements", "invoices", "service_hours", "payment_confirmations", "transfer_evidence", "security_access"] as const;
export type Destination = (typeof DESTINATIONS)[number];
export type RestrictedCode = "01" | "03" | "05";
export const RESTRICTED_CODES: RestrictedCode[] = ["01", "03", "05"];
export const RESTRICTED_LABEL: Record<RestrictedCode, string> = { "01": "Agreements", "03": "Finance", "05": "Security & access" };

export const DESTINATION_CODE: Record<Destination, RestrictedCode> = {
  agreements: "01",
  invoices: "03",
  service_hours: "03",
  payment_confirmations: "03",
  transfer_evidence: "03",
  security_access: "05",
};

const CATEGORY: Partial<Record<Destination, string>> = {
  invoices: "Invoices",
  service_hours: "Service Hours",
  payment_confirmations: "Payment Confirmations",
  transfer_evidence: "Transfer Evidence",
};

const clean = (s: string) => s.replace(/[\\/:*?"<>|\r\n]+/g, "-").trim() || "Unknown";

export type FinanceMeta = {
  /** Invoice number, confirmation number, or agreement type + version. */
  docref: string;
  /** YYYY-MM the document belongs to. */
  period: string;
  /** Agreement type label (destination agreements). */
  agreementType?: string;
};

/** Folder segments under the restricted root. */
export function buildFinancePath(destination: Destination, p: { name: string; code: string; period: string; agreementType?: string }): string[] {
  const who = `${clean(p.name)} — ${clean(p.code)}`;
  if (destination === "agreements") return [who, clean(p.agreementType ?? "Agreements")];
  if (destination === "security_access") return [who];
  const [y, m] = p.period.split("-");
  return [y!, m!, who, CATEGORY[destination]!];
}

/** `<CODE>_<YYYY-MM>_<docref>.pdf` */
export const buildFinanceFilename = (code: string, period: string, docref: string) =>
  `${clean(code)}_${clean(period)}_${clean(docref)}.pdf`;

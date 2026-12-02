import { StyleSheet, Text, View } from "@react-pdf/renderer";
import { BrandedDocument, formatDateAu, renderBranded, styles as base, TitleBlock, type OfferBranding } from "@/lib/offers/pdf";
import { formatMoney } from "./fees";
import { NO_TAX_NOTE } from "./invoices";
import { formatAbn } from "@/lib/offers/merge-values";

/** The frozen invoice as stored at submission. Every amount, rate and hour is an SQL decimal string. */
export type FrozenInvoice = {
  number: string;
  kind: "standard" | "supplementary";
  period_start: string;
  period_end: string;
  due_date: string;
  currency: string;
  total: string;
  external_number: string | null;
  contractor_snapshot: {
    employee_code: string;
    full_name: string;
    legal_name: string | null;
    business_name: string | null;
    address: string[];
    tax_identifiers: Record<string, string>;
    service_title: string | null;
    agreement_reference: string | null;
    agreement: { title: string; version_no: number; checksum: string | null };
    bank_last4: string | null;
    issue_date: string;
    payment_terms_days: number;
  };
  entity_snapshot: {
    trading_name: string;
    legal_name: string | null;
    abn: string | null;
    acn: string | null;
    registered_address: string | null;
    registered_country: string | null;
    billing_email: string | null;
  };
  lines: Array<{ kind: string; description: string; hours: string | null; rate: string | null; amount: string }>;
};

export const s = StyleSheet.create({
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#d4d4d4", paddingVertical: 5, paddingHorizontal: 6 },
  head: { fontFamily: "Helvetica-Bold", backgroundColor: "#eef0f2", borderBottomColor: "#bdbdbd" },
  total: { fontFamily: "Helvetica-Bold", borderTopWidth: 1, borderTopColor: "#1a1a1a", borderBottomWidth: 0, marginTop: 2 },
  desc: { flex: 1, paddingRight: 6 },
  num: { width: 70, textAlign: "right" },
  amt: { width: 90, textAlign: "right" },
  cols: { flexDirection: "row", marginBottom: 14 },
  stack: { flexDirection: "column", marginBottom: 14 },
  col: { flex: 1, paddingRight: 12 },
  label: { fontFamily: "Helvetica-Bold", marginBottom: 2 },
  small: { fontSize: 9, color: "#444" },
});

// Display only: drops trailing zeros of a 4-dp decimal string.
export const trim4 = (v: string) => v.replace(/(\.\d\d\d*?)0+$/, "$1");

function Party({ title, lines }: { title: string; lines: (string | null | undefined)[] }) {
  return (
    <View style={s.col}>
      <Text style={s.label}>{title}</Text>
      {lines.filter((l): l is string => !!l && l.trim() !== "").map((l, i) => (
        <Text key={i}>{l}</Text>
      ))}
    </View>
  );
}

export function InvoiceDocument({ inv, branding, logoDataUrl }: { inv: FrozenInvoice; branding: OfferBranding; logoDataUrl?: string | null }) {
  const c = inv.contractor_snapshot;
  const e = inv.entity_snapshot;
  const money = (a: string) => formatMoney(a, inv.currency);
  return (
    <BrandedDocument title={`Service Invoice ${inv.number}`} branding={branding} logoDataUrl={logoDataUrl} reference={inv.number}>
      <TitleBlock
        title={inv.kind === "supplementary" ? "Supplementary Service Invoice" : "Service Invoice"}
        meta={[`Invoice ${inv.number}`, `Issued ${formatDateAu(c.issue_date)}`]}
      />
      <View style={s.cols}>
        <Party
          title="Invoice"
          lines={[
            `Billing period: ${formatDateAu(inv.period_start)} to ${formatDateAu(inv.period_end)}`,
            `Due date: ${formatDateAu(inv.due_date)}`,
          ]}
        />
      </View>
      <View style={s.cols}>
        <Party
          title="From (service provider)"
          lines={[
            c.legal_name || c.full_name,
            c.business_name,
            ...c.address,
            `Contractor ID: ${c.employee_code}`,
            ...Object.entries(c.tax_identifiers ?? {}).map(([k, v]) => `${k}: ${v}`),
          ]}
        />
        <Party
          title="To (customer)"
          lines={[
            e.legal_name || e.trading_name,
            e.legal_name && e.legal_name !== e.trading_name ? `Trading as ${e.trading_name}` : null,
            e.registered_address,
            e.registered_country,
            e.abn ? `ABN ${formatAbn(e.abn)}` : null,
            e.acn ? `ACN ${e.acn}` : null,
          ]}
        />
      </View>
      <Text style={base.paragraph}>
        Services: {c.service_title ?? "Contracted services"}. Agreement: {c.agreement.title} version {c.agreement.version_no}
        {c.agreement.checksum ? ` (checksum ${c.agreement.checksum.slice(0, 12)})` : ""}
        {c.agreement_reference ? `, reference ${c.agreement_reference}` : ""}.
      </Text>

      <View style={[s.row, s.head]}>
        <Text style={s.desc}>Description</Text>
        <Text style={s.num}>Hours</Text>
        <Text style={s.num}>Rate</Text>
        <Text style={s.amt}>Amount</Text>
      </View>
      {inv.lines.map((l, i) => (
        <View key={i} style={s.row} wrap={false}>
          <Text style={s.desc}>{l.kind === "reimbursement" ? `Reimbursement: ${l.description}` : l.description}</Text>
          <Text style={s.num}>{l.hours ? trim4(l.hours) : "—"}</Text>
          <Text style={s.num}>{l.rate ? trim4(l.rate) : "—"}</Text>
          <Text style={s.amt}>{money(l.amount)}</Text>
        </View>
      ))}
      <View style={[s.row, s.total]}>
        <Text style={s.desc}>Total payable</Text>
        <Text style={s.amt}>{money(inv.total)}</Text>
      </View>

      <View style={{ marginTop: 14 }}>
        <Text>Currency: {inv.currency}. Payment terms: {c.payment_terms_days} days from the issue date.</Text>
        <Text>{c.bank_last4 ? `Payment to the account on file ending ••${c.bank_last4}.` : "Payment to the account on file."}</Text>
        <Text style={[s.small, { marginTop: 8 }]}>{NO_TAX_NOTE}</Text>
      </View>
    </BrandedDocument>
  );
}

export function renderInvoicePdf(inv: FrozenInvoice, branding: OfferBranding): Promise<Buffer> {
  return renderBranded((logo) => <InvoiceDocument inv={inv} branding={branding} logoDataUrl={logo} />, branding);
}

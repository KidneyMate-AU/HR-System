import { Text, View } from "@react-pdf/renderer";
import { BrandedDocument, formatDateAu, renderBranded, TitleBlock, type OfferBranding } from "@/lib/offers/pdf";
import { formatMoney } from "./fees";
import { s } from "./invoice-pdf";
import { formatAbn } from "@/lib/offers/merge-values";
import { METHOD_LABELS, type PaymentMethod } from "./payments";

export type ConfirmationData = {
  confirmation_no: string;
  invoice_number: string;
  period_start: string;
  period_end: string;
  currency: string;
  amount_due: string;
  amount_sent: string;
  outstanding_after: string;
  paid_on: string;
  method: PaymentMethod;
  transaction_ref: string | null;
  receipt_ref: string | null;
  issued_on: string;
  authorised_by: string;
  contractor: { name: string; code: string; service_title: string | null };
  entity: { trading_name: string; legal_name: string | null; abn: string | null; acn: string | null; registered_address: string | null; registered_country: string | null };
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.row}>
      <Text style={s.desc}>{label}</Text>
      <Text style={{ flex: 2 }}>{value}</Text>
    </View>
  );
}

export function ConfirmationDocument({ c, branding, logoDataUrl }: { c: ConfirmationData; branding: OfferBranding; logoDataUrl?: string | null }) {
  const money = (a: string) => formatMoney(a, c.currency);
  const e = c.entity;
  return (
    <BrandedDocument title={`Payment Confirmation ${c.confirmation_no}`} branding={branding} logoDataUrl={logoDataUrl} reference={c.confirmation_no}>
      <TitleBlock title="Payment Confirmation" meta={[`Confirmation ${c.confirmation_no}`, `Issued ${formatDateAu(c.issued_on)}`]} />
      <Row label="Confirmation number" value={c.confirmation_no} />
      <Row label="Invoice" value={c.invoice_number} />
      <Row label="Contractor" value={`${c.contractor.name} (${c.contractor.code})`} />
      <Row label="Billing period" value={`${formatDateAu(c.period_start)} to ${formatDateAu(c.period_end)}`} />
      <Row label="Service" value={c.contractor.service_title ?? "Contracted services"} />
      <Row label="Invoice amount (amount due)" value={money(c.amount_due)} />
      <Row label="Payment amount" value={`${money(c.amount_sent)} (${c.currency})`} />
      <Row label="Outstanding after this payment" value={money(c.outstanding_after)} />
      <Row label="Payment date" value={formatDateAu(c.paid_on)} />
      <Row label="Method" value={METHOD_LABELS[c.method]} />
      {c.transaction_ref ? <Row label="Transaction reference" value={c.transaction_ref} /> : null}
      <View style={{ marginTop: 14 }}>
        <Text style={s.label}>Paid by</Text>
        {[e.legal_name || e.trading_name, e.registered_address, e.registered_country, e.abn ? `ABN ${formatAbn(e.abn)}` : null, e.acn ? `ACN ${e.acn}` : null]
          .filter((l): l is string => !!l)
          .map((l, i) => <Text key={i}>{l}</Text>)}
      </View>
      <View style={{ marginTop: 14 }}>
        <Text>Authorised by {c.authorised_by} on {formatDateAu(c.issued_on)}.</Text>
        <Text style={[s.small, { marginTop: 6 }]}>
          {c.receipt_ref ? `Transfer evidence held by KidneyMate (ref ${c.receipt_ref}).` : "No transfer evidence was attached when this confirmation was issued."}
        </Text>
      </View>
    </BrandedDocument>
  );
}

export function renderConfirmationPdf(c: ConfirmationData, branding: OfferBranding): Promise<Buffer> {
  return renderBranded((logo) => <ConfirmationDocument c={c} branding={branding} logoDataUrl={logo} />, branding);
}

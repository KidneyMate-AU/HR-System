import { Text, View } from "@react-pdf/renderer";
import { BrandedDocument, formatDateAu, renderBranded, styles as base, TitleBlock, type OfferBranding } from "@/lib/offers/pdf";
import { formatMoney } from "./fees";
import { s, trim4 } from "./invoice-pdf";
import type { Statement } from "./statement";

// Minutes → hours, display only.
const hrs = (min: number | null) => (min === null ? "—" : (min / 60).toFixed(2));

/** The service-hours statement frozen on an invoice (never recomputed). */
export function StatementDocument({
  st,
  heading,
  branding,
  logoDataUrl,
}: {
  st: Statement;
  heading: { contractor: string; invoiceNumber: string };
  branding: OfferBranding;
  logoDataUrl?: string | null;
}) {
  const money = (a: string) => (st.currency ? formatMoney(a, st.currency) : a);
  return (
    <BrandedDocument title={`Service-hours statement ${heading.invoiceNumber}`} branding={branding} logoDataUrl={logoDataUrl} reference={heading.invoiceNumber}>
      <TitleBlock title="Service-hours statement" meta={[`Invoice ${heading.invoiceNumber}`]} />
      <Text>{heading.contractor}</Text>
      <Text style={base.paragraph}>Billing period: {formatDateAu(st.period.start)} to {formatDateAu(st.period.end)}</Text>

      <Text style={base.h3}>Hours</Text>
      <Text style={base.paragraph}>
        Contracted {trim4(st.target_hours ?? "0")} h · Recorded {hrs(st.minutes.recorded)} h · Approved {hrs(st.minutes.approved)} h ·
        Pending {hrs(st.minutes.pending)} h · Disputed {hrs(st.minutes.disputed)} h · Breaks {hrs(st.minutes.breaks)} h
      </Text>

      <Text style={base.h3}>Days</Text>
      <View style={[s.row, s.head]}>
        <Text style={s.desc}>Date</Text>
        <Text style={s.amt}>Status</Text>
        <Text style={s.num}>Net h</Text>
        <Text style={s.num}>Break h</Text>
      </View>
      {st.days.map((d) => (
        <View key={d.work_date} style={s.row} wrap={false}>
          <Text style={s.desc}>{formatDateAu(d.work_date)}</Text>
          <Text style={s.amt}>{d.status.replaceAll("_", " ")}</Text>
          <Text style={s.num}>{hrs(d.net_min)}</Text>
          <Text style={s.num}>{hrs(d.break_min)}</Text>
        </View>
      ))}
      {st.exceptions.length > 0 ? (
        <Text style={[s.small, { marginTop: 6 }]}>
          Not included (not approved): {st.exceptions.map((e) => `${formatDateAu(e.work_date)} ${e.status.replaceAll("_", " ")}`).join(", ")}
        </Text>
      ) : null}

      <Text style={[base.h3, { marginTop: 10 }]}>Calculation</Text>
      {st.lines.map((l, i) => (
        <View key={i} style={s.row} wrap={false}>
          <Text style={s.desc}>{l.description}</Text>
          <Text style={s.num}>{trim4(l.hours)}</Text>
          <Text style={s.num}>{l.rate ? trim4(l.rate) : "—"}</Text>
          <Text style={s.amt}>{money(l.amount)}</Text>
        </View>
      ))}
      <View style={[s.row, s.total]}>
        <Text style={s.desc}>Statement total</Text>
        <Text style={s.amt}>{money(st.total)}</Text>
      </View>
    </BrandedDocument>
  );
}

export function renderStatementPdf(st: Statement, heading: { contractor: string; invoiceNumber: string }, branding: OfferBranding): Promise<Buffer> {
  return renderBranded((logo) => <StatementDocument st={st} heading={heading} branding={branding} logoDataUrl={logo} />, branding);
}

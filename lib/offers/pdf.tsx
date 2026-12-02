import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Inline, OfferBlock } from "./markdown";
import { parseOfferMarkdown } from "./markdown";

export type OfferBranding = {
  orgName: string;
  /** Company name and contact lines for the footer. */
  details: string[];
  accent?: string;
  logoDataUrl?: string | null;
};

const GREY = "#555555";
const RULE = "#d4d4d4";

export const styles = StyleSheet.create({
  // A4 with about 2.2 cm margins.
  page: { paddingTop: 62, paddingBottom: 76, paddingHorizontal: 62, fontFamily: "Helvetica", fontSize: 10.5, color: "#1a1a1a" },
  letterhead: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingBottom: 10, borderBottomWidth: 2, marginBottom: 22 },
  letterLeft: { flex: 1, paddingRight: 16 },
  letterRight: { maxWidth: 240, alignItems: "flex-end" },
  letterLine: { fontSize: 8.5, lineHeight: 1.4, color: GREY, textAlign: "right" },
  logo: { height: 40, maxWidth: 170, objectFit: "contain" },
  orgName: { fontFamily: "Helvetica-Bold", fontSize: 16 },
  titleBlock: { marginBottom: 16 },
  meta: { fontSize: 9, color: GREY, lineHeight: 1.4 },
  h1: { fontFamily: "Helvetica-Bold", fontSize: 18, lineHeight: 1.25, marginBottom: 6 },
  h2: { fontFamily: "Helvetica-Bold", fontSize: 13, lineHeight: 1.3, marginTop: 12, marginBottom: 5 },
  h3: { fontFamily: "Helvetica-Bold", fontSize: 11, lineHeight: 1.3, marginTop: 8, marginBottom: 4 },
  paragraph: { marginBottom: 8 },
  listItem: { flexDirection: "row", marginBottom: 3, paddingLeft: 10 },
  marker: { width: 16 },
  itemText: { flex: 1 },
  rule: { borderBottomWidth: 1, borderBottomColor: RULE, marginVertical: 10 },
  footer: { position: "absolute", left: 62, right: 62, bottom: 30, height: 24, borderTopWidth: 0.5, borderTopColor: RULE, paddingTop: 6 },
  footerText: { fontSize: 8, color: GREY },
});

/** Australian date, "2 December 2026". A bare yyyy-mm-dd is a calendar date and never shifts zone. */
export function formatDateAu(input: string | Date | null | undefined): string {
  if (!input) return "";
  const bare = typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input);
  const d = bare ? new Date(`${input}T00:00:00Z`) : new Date(input);
  if (Number.isNaN(d.getTime())) return String(input);
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: bare ? "UTC" : "Australia/Melbourne" });
}

/** "2 December 2026, 3:45 pm AEDT" in Melbourne time. */
export function formatDateTimeAu(input: string | Date): string {
  const d = new Date(input);
  const date = formatDateAu(d);
  const time = d.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: "Australia/Melbourne", timeZoneName: "short" });
  return `${date}, ${time}`;
}

function Runs({ runs }: { runs: Inline[] }) {
  return (
    <>
      {runs.map((r, i) => (
        <Text
          key={i}
          style={{
            fontFamily: r.bold && r.italic ? "Helvetica-BoldOblique" : r.bold ? "Helvetica-Bold" : r.italic ? "Helvetica-Oblique" : "Helvetica",
          }}
        >
          {r.text}
        </Text>
      ))}
    </>
  );
}

function Block({ block }: { block: OfferBlock }) {
  switch (block.kind) {
    case "heading":
      return (
        <Text minPresenceAhead={50} style={block.level === 1 ? styles.h1 : block.level === 2 ? styles.h2 : styles.h3}>
          {block.text.map((r) => r.text).join("")}
        </Text>
      );
    case "paragraph":
      return (
        <Text style={styles.paragraph}>
          <Runs runs={block.text} />
        </Text>
      );
    case "list":
      return (
        <View style={{ marginBottom: 10 }}>
          {block.items.map((item, i) => (
            <View key={i} style={styles.listItem} wrap={false}>
              <Text style={styles.marker}>{block.ordered ? `${i + 1}.` : "•"}</Text>
              <Text style={styles.itemText}>
                <Runs runs={item} />
              </Text>
            </View>
          ))}
        </View>
      );
    case "rule":
      return <View style={styles.rule} />;
  }
}

export type Execution = {
  typedName: string;
  /** Base64 PNG, no data-URL prefix. */
  signaturePng: string;
  signedAt: Date | string;
  ip: string | null;
  reference: string;
  versionNo: number;
  checksum: string | null;
};

function ExecutionSection({ x }: { x: Execution }) {
  return (
    <View wrap={false} style={{ marginTop: 18 }}>
      <Text style={styles.h2}>Execution</Text>
      <Text style={styles.paragraph}>Signed for and on behalf of the recipient</Text>
      <View style={{ borderBottomWidth: 0.75, borderBottomColor: "#1a1a1a", width: 190, paddingBottom: 2, marginTop: 4 }}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt text */}
        <Image src={`data:image/png;base64,${x.signaturePng}`} style={{ width: 142, maxHeight: 64, objectFit: "contain", objectPosition: "left" }} />
      </View>
      <Text style={{ fontFamily: "Helvetica-Bold", marginTop: 4 }}>{x.typedName}</Text>
      <Text>{formatDateTimeAu(x.signedAt)}</Text>
      <Text style={[styles.meta, { marginTop: 6 }]}>
        Reference {x.reference}, version {x.versionNo}
        {x.checksum ? `, document checksum ${x.checksum.slice(0, 16)}` : ""}
      </Text>
      <Text style={styles.meta}>Signed electronically via KidneyMate HR{x.ip ? ` from IP ${x.ip}` : ""}</Text>
    </View>
  );
}

export function OfferDocument({
  blocks,
  branding,
  logoDataUrl,
  reference,
  execution,
}: {
  blocks: OfferBlock[];
  branding: OfferBranding;
  logoDataUrl?: string | null;
  reference?: string;
  execution?: Execution;
}) {
  return (
    <BrandedDocument title="Offer letter" branding={branding} logoDataUrl={logoDataUrl} reference={reference}>
      {blocks.map((b, i) => (
        <Block key={i} block={b} />
      ))}
      {execution ? <ExecutionSection x={execution} /> : null}
    </BrandedDocument>
  );
}

/** Title, then reference / version / issue date where the document has them. */
export function TitleBlock({ title, meta = [] }: { title: string; meta?: (string | null | undefined)[] }) {
  const lines = meta.filter((m): m is string => !!m);
  return (
    <View style={styles.titleBlock}>
      <Text style={styles.h1}>{title}</Text>
      {lines.length > 0 ? <Text style={styles.meta}>{lines.join("   |   ")}</Text> : null}
    </View>
  );
}

/** The branded A4 layout (letterhead, footer with page numbers) shared by every generated PDF. */
export function BrandedDocument({
  title,
  branding,
  logoDataUrl,
  reference,
  children,
}: {
  title: string;
  branding: OfferBranding;
  logoDataUrl?: string | null;
  /** Shown in the footer of every page. */
  reference?: string;
  children: React.ReactNode;
}) {
  const logo = logoDataUrl === undefined ? branding.logoDataUrl : logoDataUrl;
  const accent = branding.accent ?? "#0F6E7A";
  const abn = branding.details.find((d) => d.startsWith("ABN "));
  const footerLeft = [branding.details[0] ?? branding.orgName, abn].filter(Boolean).join("  |  ");
  return (
    <Document title={title} author={branding.orgName} creator={branding.orgName} producer={branding.orgName}>
      <Page size="A4" style={styles.page}>
        <View style={[styles.letterhead, { borderBottomColor: accent }]}>
          <View style={styles.letterLeft}>
            {logo ? (
              // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt text
              <Image src={logo} style={styles.logo} />
            ) : (
              <Text style={[styles.orgName, { color: accent }]}>{branding.orgName}</Text>
            )}
          </View>
          <View style={styles.letterRight}>
            {branding.details.map((d, i) => (
              <Text key={i} style={styles.letterLine}>
                {d}
              </Text>
            ))}
          </View>
        </View>
        {/* Line height lives here, not on the page: a page-level line height makes page-number text vanish in react-pdf. */}
        <View style={{ lineHeight: 1 }}>{children}</View>
        <View fixed style={styles.footer}>
          <Text
            style={styles.footerText}
            render={({ pageNumber, totalPages }) => `${footerLeft}${reference ? `  |  Ref ${reference}` : ""}  |  Page ${pageNumber} of ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  );
}

/** Renders with the logo, and again without it if the logo can't be decoded. */
export async function renderBranded(
  make: (logoDataUrl?: string | null) => React.ReactElement<React.ComponentProps<typeof Document>>,
  branding: OfferBranding,
): Promise<Buffer> {
  try {
    return await renderToBuffer(make());
  } catch (e) {
    if (!branding.logoDataUrl) throw e;
    return renderToBuffer(make(null));
  }
}

/** Renders the offer markdown to a PDF. A logo that can't be decoded is left out rather than failing the offer. */
export async function renderOfferPdf(md: string, branding: OfferBranding, opts: { reference?: string; execution?: Execution } = {}): Promise<Buffer> {
  const blocks = parseOfferMarkdown(md);
  return renderBranded(
    (logo) => <OfferDocument blocks={blocks} branding={branding} logoDataUrl={logo} reference={opts.reference} execution={opts.execution} />,
    branding,
  );
}

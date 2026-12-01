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

export const styles = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 72, paddingHorizontal: 54, fontFamily: "Helvetica", fontSize: 10.5, lineHeight: 1.45, color: "#1a1a1a" },
  header: { flexDirection: "row", alignItems: "center", marginBottom: 24, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: "#d4d4d4" },
  logo: { height: 36, maxWidth: 160, objectFit: "contain" },
  orgName: { fontFamily: "Helvetica-Bold", fontSize: 16 },
  h1: { fontFamily: "Helvetica-Bold", fontSize: 20, marginBottom: 12 },
  h2: { fontFamily: "Helvetica-Bold", fontSize: 14, marginTop: 8, marginBottom: 6 },
  h3: { fontFamily: "Helvetica-Bold", fontSize: 12, marginTop: 6, marginBottom: 4 },
  paragraph: { marginBottom: 10 },
  listItem: { flexDirection: "row", marginBottom: 3, paddingLeft: 10 },
  marker: { width: 16 },
  itemText: { flex: 1 },
  rule: { borderBottomWidth: 1, borderBottomColor: "#d4d4d4", marginVertical: 10 },
  footer: { position: "absolute", left: 54, right: 54, bottom: 28, borderTopWidth: 1, borderTopColor: "#d4d4d4", paddingTop: 6, fontSize: 8, color: "#555", textAlign: "center" },
  pageNo: { marginTop: 2 },
});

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
        <Text style={block.level === 1 ? styles.h1 : block.level === 2 ? styles.h2 : styles.h3}>
          <Runs runs={block.text.map((r) => ({ ...r, bold: undefined, italic: undefined }))} />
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

export function OfferDocument({
  blocks,
  branding,
  logoDataUrl,
}: {
  blocks: OfferBlock[];
  branding: OfferBranding;
  logoDataUrl?: string | null;
}) {
  return (
    <BrandedDocument title="Offer letter" branding={branding} logoDataUrl={logoDataUrl}>
      {blocks.map((b, i) => (
        <Block key={i} block={b} />
      ))}
    </BrandedDocument>
  );
}

/** The branded A4 layout (logo or name header, company footer, page numbers) shared by every generated PDF. */
export function BrandedDocument({
  title,
  branding,
  logoDataUrl,
  children,
}: {
  title: string;
  branding: OfferBranding;
  logoDataUrl?: string | null;
  children: React.ReactNode;
}) {
  const logo = logoDataUrl === undefined ? branding.logoDataUrl : logoDataUrl;
  return (
    <Document title={title} author={branding.orgName} creator={branding.orgName} producer={branding.orgName}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header} fixed>
          {logo ? (
            // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt text
            <Image src={logo} style={styles.logo} />
          ) : (
            <Text style={[styles.orgName, { color: branding.accent ?? "#0F6E7A" }]}>{branding.orgName}</Text>
          )}
        </View>
        {children}
        <View style={styles.footer} fixed>
          {branding.details.length > 0 ? <Text>{branding.details.join("  |  ")}</Text> : null}
          <Text style={styles.pageNo} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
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
export async function renderOfferPdf(md: string, branding: OfferBranding): Promise<Buffer> {
  const blocks = parseOfferMarkdown(md);
  return renderBranded((logo) => <OfferDocument blocks={blocks} branding={branding} logoDataUrl={logo} />, branding);
}

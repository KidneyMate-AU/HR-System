import { describe, expect, it } from "vitest";
import { parseOfferMarkdown } from "@/lib/offers/markdown";

describe("parseOfferMarkdown", () => {
  it("parses headings, bold text, lists and drops raw HTML", () => {
    const blocks = parseOfferMarkdown("# T\n\n**Bold** text\n\n- a\n- b\n\n<script>x</script>");
    expect(blocks).toEqual([
      { kind: "heading", level: 1, text: [{ text: "T" }] },
      { kind: "paragraph", text: [{ text: "Bold", bold: true }, { text: " text" }] },
      { kind: "list", ordered: false, items: [[{ text: "a" }], [{ text: "b" }]] },
    ]);
    expect(JSON.stringify(blocks)).not.toContain("<script>");
  });

  it("turns links into plain text and drops images and code", () => {
    const blocks = parseOfferMarkdown("[link](http://x) and ![alt](http://i/p.png)\n\n```\ncode\n```");
    expect(blocks).toEqual([{ kind: "paragraph", text: [{ text: "link and" }] }]);
  });

  it("supports italics, ordered lists, rules, h2/h3 and soft line breaks", () => {
    const blocks = parseOfferMarkdown("## H2\n\n### H3\n\n*it*\nnext\n\n---\n\n1. one\n2. two");
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "heading", "paragraph", "rule", "list"]);
    expect(blocks[2]).toEqual({ kind: "paragraph", text: [{ text: "it", italic: true }, { text: "\nnext" }] });
    expect(blocks[4]).toMatchObject({ kind: "list", ordered: true });
  });

  it("clamps deeper headings to level 3", () => {
    expect(parseOfferMarkdown("##### Deep")[0]).toMatchObject({ kind: "heading", level: 3 });
  });

  it("drops inline HTML tags but keeps their text", () => {
    const [p] = parseOfferMarkdown("a <b>x</b> c");
    expect(p).toEqual({ kind: "paragraph", text: [{ text: "a x c" }] });
  });
});

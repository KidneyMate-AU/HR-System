import { marked, type Token, type Tokens } from "marked";

export type Inline = { text: string; bold?: boolean; italic?: boolean };

export type OfferBlock =
  | { kind: "heading"; level: 1 | 2 | 3; text: Inline[] }
  | { kind: "paragraph"; text: Inline[] }
  | { kind: "list"; ordered: boolean; items: Inline[][] }
  | { kind: "rule" };

type Style = { bold?: boolean; italic?: boolean };

function push(out: Inline[], text: string, style: Style) {
  if (text === "") return;
  const last = out[out.length - 1];
  if (last && !!last.bold === !!style.bold && !!last.italic === !!style.italic) {
    last.text += text;
    return;
  }
  const run: Inline = { text };
  if (style.bold) run.bold = true;
  if (style.italic) run.italic = true;
  out.push(run);
}

/** Flattens inline tokens into styled runs. HTML, images and anything unknown are dropped; links keep only their text. */
function inlines(tokens: Token[] | undefined, style: Style, out: Inline[]): Inline[] {
  for (const t of tokens ?? []) {
    switch (t.type) {
      case "text":
      case "escape":
      case "codespan":
        if ("tokens" in t && Array.isArray(t.tokens) && t.tokens.length > 0) inlines(t.tokens, style, out);
        else push(out, (t as Tokens.Text).text, style);
        break;
      case "strong":
        inlines((t as Tokens.Strong).tokens, { ...style, bold: true }, out);
        break;
      case "em":
        inlines((t as Tokens.Em).tokens, { ...style, italic: true }, out);
        break;
      case "del":
      case "link":
        inlines((t as Tokens.Link).tokens, style, out);
        break;
      case "br":
        push(out, "\n", style);
        break;
      default:
        break;
    }
  }
  return out;
}

function trimRuns(runs: Inline[]): Inline[] {
  if (runs.length === 0) return runs;
  runs[0]!.text = runs[0]!.text.replace(/^\s+/, "");
  const last = runs[runs.length - 1]!;
  last.text = last.text.replace(/\s+$/, "");
  return runs.filter((r) => r.text !== "");
}

function listItems(list: Tokens.List, out: Inline[][]) {
  for (const item of list.items) {
    const runs: Inline[] = [];
    for (const child of item.tokens) {
      if (child.type === "list") continue;
      inlines([child], {}, runs);
    }
    const trimmed = trimRuns(runs);
    if (trimmed.length > 0) out.push(trimmed);
    for (const child of item.tokens) if (child.type === "list") listItems(child as Tokens.List, out);
  }
}

/** Parses the small markdown subset offers use. Raw HTML, images, code and tables are never rendered. */
export function parseOfferMarkdown(md: string): OfferBlock[] {
  const blocks: OfferBlock[] = [];
  for (const token of marked.lexer(md ?? "")) {
    if (token.type === "heading") {
      const h = token as Tokens.Heading;
      const text = trimRuns(inlines(h.tokens, {}, []));
      blocks.push({ kind: "heading", level: Math.min(Math.max(h.depth, 1), 3) as 1 | 2 | 3, text });
    } else if (token.type === "paragraph") {
      const text = trimRuns(inlines((token as Tokens.Paragraph).tokens, {}, []));
      if (text.length > 0) blocks.push({ kind: "paragraph", text });
    } else if (token.type === "list") {
      const items: Inline[][] = [];
      listItems(token as Tokens.List, items);
      if (items.length > 0) blocks.push({ kind: "list", ordered: (token as Tokens.List).ordered, items });
    } else if (token.type === "blockquote") {
      // A template notice: kept visible, in italics.
      for (const child of (token as Tokens.Blockquote).tokens) {
        if (child.type !== "paragraph") continue;
        const text = trimRuns(inlines((child as Tokens.Paragraph).tokens, { italic: true }, []));
        if (text.length > 0) blocks.push({ kind: "paragraph", text });
      }
    } else if (token.type === "hr") {
      blocks.push({ kind: "rule" });
    }
  }
  return blocks;
}

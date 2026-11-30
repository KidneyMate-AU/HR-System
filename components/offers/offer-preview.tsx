import type { Inline, OfferBlock } from "@/lib/offers/markdown";

function Runs({ runs }: { runs: Inline[] }) {
  return (
    <>
      {runs.map((r, i) => {
        const text = r.bold ? <strong key={i}>{r.text}</strong> : <span key={i}>{r.text}</span>;
        return r.italic ? <em key={i}>{text}</em> : text;
      })}
    </>
  );
}

/** The offer's blocks as React elements, styled to look like the PDF page. */
export function OfferPreview({ blocks }: { blocks: OfferBlock[] }) {
  return (
    <article
      aria-label="Offer preview"
      className="flex flex-col gap-3 rounded-lg border bg-white p-6 text-sm leading-relaxed text-neutral-900 shadow-sm"
    >
      {blocks.length === 0 ? <p className="text-neutral-500">Nothing to preview yet.</p> : null}
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "heading":
            return b.level === 1 ? (
              <h2 key={i} className="text-xl font-bold">
                <Runs runs={b.text} />
              </h2>
            ) : b.level === 2 ? (
              <h3 key={i} className="mt-2 text-base font-bold">
                <Runs runs={b.text} />
              </h3>
            ) : (
              <h4 key={i} className="mt-1 text-sm font-bold">
                <Runs runs={b.text} />
              </h4>
            );
          case "paragraph":
            return (
              <p key={i} className="whitespace-pre-line">
                <Runs runs={b.text} />
              </p>
            );
          case "list": {
            const Tag = b.ordered ? "ol" : "ul";
            return (
              <Tag key={i} className={b.ordered ? "list-decimal pl-6" : "list-disc pl-6"}>
                {b.items.map((item, j) => (
                  <li key={j}>
                    <Runs runs={item} />
                  </li>
                ))}
              </Tag>
            );
          }
          case "rule":
            return <hr key={i} className="border-neutral-300" />;
        }
      })}
    </article>
  );
}

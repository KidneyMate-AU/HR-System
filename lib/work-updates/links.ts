export const MAX_LINKS = 20;
export const MAX_LINK_LENGTH = 2000;

/** The cleaned list, or an error message: at most 20 links, http(s) only, 2000 characters each. */
export function parseLinks(input: unknown): { ok: true; links: string[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: "Links must be a list." };
  const links = input.map((l) => (typeof l === "string" ? l.trim() : "")).filter(Boolean);
  if (links.length > MAX_LINKS) return { ok: false, error: `Add at most ${MAX_LINKS} links.` };
  for (const l of links) {
    if (l.length > MAX_LINK_LENGTH) return { ok: false, error: `Each link must be ${MAX_LINK_LENGTH} characters or fewer.` };
    try {
      if (!["http:", "https:"].includes(new URL(l).protocol)) throw new Error();
    } catch {
      return { ok: false, error: "Links must start with http:// or https://." };
    }
  }
  return { ok: true, links };
}

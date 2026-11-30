/**
 * Generates a username from a full name: diacritics stripped (NFKD), everything
 * except ASCII letters/digits removed, case preserved. On collision (compared
 * case-insensitively against `taken`, which holds lower-cased usernames) a numeric
 * suffix starting at 2 is appended.
 */
export function generateUsername(fullName: string, taken: ReadonlySet<string>): string {
  const base = fullName.normalize("NFKD").replace(/[^A-Za-z0-9]/g, "");
  if (base.length === 0) {
    throw new Error("Full name must contain letters or digits");
  }
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}${n}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

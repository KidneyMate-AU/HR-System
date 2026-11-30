export const PASSWORD_MIN_LENGTH = 12;
/**
 * Supabase Auth hashes with bcrypt, which refuses anything over 72 bytes. Checked here,
 * before a link is consumed, so Supabase never rejects a password after the link is spent.
 */
export const PASSWORD_MAX_BYTES = 72;

/** UTF-8 length, as Buffer.byteLength(password, "utf8") counts it; works in the browser too. */
function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Everything wrong with a new password, in display order; empty when it is acceptable.
 * Pure, so the server enforces it and the form can describe it with the same rules.
 */
export function passwordProblems(password: string, username: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters.`);
  if (utf8Bytes(password) > PASSWORD_MAX_BYTES) problems.push(`Use no more than ${PASSWORD_MAX_BYTES} characters.`);
  const name = username.trim().toLowerCase();
  if (name && password.toLowerCase().includes(name)) problems.push("Don't include your username.");
  return problems;
}

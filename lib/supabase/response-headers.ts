/**
 * Copies the headers @supabase/ssr hands to `setAll` (Cache-Control no-store, Expires,
 * Pragma) onto a response. A response that sets auth cookies must never be cached by a
 * CDN or proxy, or one user's session could be served to another.
 */
export function applyAuthResponseHeaders(target: Headers, headers: Record<string, string>): void {
  for (const [name, value] of Object.entries(headers)) target.set(name, value);
}

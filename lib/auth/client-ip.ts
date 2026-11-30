type HeaderReader = { get(name: string): string | null };

/**
 * The client address for the per-IP sign-in throttle. Netlify sets
 * `x-nf-client-connection-ip` itself, so it is preferred over `x-forwarded-for`,
 * whose leading entries a client can supply.
 */
export function clientIpFrom(headers: HeaderReader): string {
  const netlify = headers.get("x-nf-client-connection-ip")?.trim();
  if (netlify) return netlify;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

export type Portal = "admin" | "staff";

export const ADMIN_ACTIVITY_COOKIE = "km_admin_seen";
export const ADMIN_IDLE_LIMIT_MS = 12 * 60 * 60 * 1000;

export function resolvePortal(host: string | null): Portal {
  const hostname = (host ?? "").split(":", 1)[0]?.toLowerCase() ?? "";
  return hostname.startsWith("admin.") ? "admin" : "staff";
}

/**
 * The host the browser asked for. Next.js renders a server action's redirect target
 * through an internal fetch to its own origin (Host: localhost), carrying the original
 * host only in X-Forwarded-Host, so that header wins when present.
 */
export function requestHost(forwardedHost: string | null, host: string | null): string | null {
  const forwarded = forwardedHost?.split(",", 1)[0]?.trim();
  return forwarded || host;
}

export type RewriteResult = { kind: "rewrite"; path: string } | { kind: "not_found" };

export function rewritePath(portal: Portal, pathname: string): RewriteResult {
  if (/^\/(admin|staff)(\/|$)/.test(pathname)) return { kind: "not_found" };
  return { kind: "rewrite", path: `/${portal}${pathname === "/" ? "" : pathname}` };
}

export function isAdminSessionExpired(lastSeenMs: number | null, nowMs: number): boolean {
  return lastSeenMs !== null && nowMs - lastSeenMs > ADMIN_IDLE_LIMIT_MS;
}

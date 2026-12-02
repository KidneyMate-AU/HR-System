export type Portal = "admin" | "staff";

export const ADMIN_ACTIVITY_COOKIE = "km_admin_seen";
export const ADMIN_IDLE_LIMIT_MS = 12 * 60 * 60 * 1000;
/**
 * The activity cookie is rewritten at most this often. Rewriting it on every request
 * makes Next.js treat every admin server action as revalidating, re-rendering the page.
 */
export const ADMIN_ACTIVITY_REFRESH_MS = 60_000;

export function resolvePortal(host: string | null): Portal {
  const hostname = (host ?? "").split(":", 1)[0]?.toLowerCase() ?? "";
  return hostname.startsWith("admin.") ? "admin" : "staff";
}

function hostnameOf(host: string): string {
  const trimmed = host.trim().toLowerCase();
  if (trimmed.startsWith("[")) return trimmed.slice(0, trimmed.indexOf("]") + 1);
  return trimmed.split(":", 1)[0] ?? "";
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The host the browser asked for. Next.js renders a server action's redirect target
 * through an internal fetch to its own loopback origin (Host: localhost), carrying the
 * original host only in X-Forwarded-Host. Honour that header only in that case;
 * otherwise Host wins, so a client cannot pick the portal by spoofing it.
 */
export function requestHost(forwardedHost: string | null, host: string | null): string | null {
  if (host && LOOPBACK_HOSTNAMES.has(hostnameOf(host))) {
    const forwarded = forwardedHost?.split(",", 1)[0]?.trim();
    if (forwarded) return forwarded;
  }
  return host;
}

/** The portal a request is for, from its Host (and X-Forwarded-Host, per requestHost). */
export function portalFromHeaders(headers: { get(name: string): string | null }): Portal {
  return resolvePortal(requestHost(headers.get("x-forwarded-host"), headers.get("host")));
}

export type RewriteResult = { kind: "rewrite"; path: string } | { kind: "not_found" };

/** Pages reached from an emailed link: staff portal only, and open to signed-out visitors. */
const STAFF_LINK_PATHS = new Set(["/activate", "/reset-password", "/auth/callback"]);

export function rewritePath(portal: Portal, pathname: string): RewriteResult {
  if (/^\/(admin|staff)(\/|$)/.test(pathname)) return { kind: "not_found" };
  // Answer 404 on the admin host even when signed out, rather than bouncing to sign-in.
  if (portal === "admin" && STAFF_LINK_PATHS.has(pathname)) return { kind: "not_found" };
  return { kind: "rewrite", path: `/${portal}${pathname === "/" ? "" : pathname}` };
}

/** Paths the proxy serves without a session (cross-portal 404s are handled separately). */
export function isPublicPath(portal: Portal, pathname: string): boolean {
  if (pathname === "/login") return true;
  if (portal === "admin") return pathname === "/mfa";
  return STAFF_LINK_PATHS.has(pathname);
}

export function isAdminSessionExpired(lastSeenMs: number | null, nowMs: number): boolean {
  return lastSeenMs !== null && nowMs - lastSeenMs > ADMIN_IDLE_LIMIT_MS;
}

/** True when the activity cookie is missing, older than the refresh threshold, or in the future. */
export function shouldRefreshAdminActivity(lastSeenMs: number | null, nowMs: number): boolean {
  return lastSeenMs === null || lastSeenMs > nowMs || nowMs - lastSeenMs > ADMIN_ACTIVITY_REFRESH_MS;
}

export type AdminIdleDecision = "expired" | "refresh" | "keep";

/**
 * What the proxy does for a signed-in admin-portal request. A missing activity cookie
 * counts as expired: signInAdmin always sets it, so a session without one is not ours
 * to extend.
 */
export function adminIdleDecision(lastSeenMs: number | null, nowMs: number): AdminIdleDecision {
  if (lastSeenMs === null || isAdminSessionExpired(lastSeenMs, nowMs)) return "expired";
  return shouldRefreshAdminActivity(lastSeenMs, nowMs) ? "refresh" : "keep";
}

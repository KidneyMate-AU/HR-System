import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  ADMIN_ACTIVITY_COOKIE,
  adminIdleDecision,
  requestHost,
  resolvePortal,
  rewritePath,
} from "@/lib/portal";
import {
  ADMIN_ACTIVITY_COOKIE_OPTIONS,
  applySessionCookieOptions,
  publicSupabaseEnv,
  SESSION_COOKIE_OPTIONS,
} from "@/lib/supabase/env";
import { applyAuthResponseHeaders } from "@/lib/supabase/response-headers";

export async function proxy(request: NextRequest) {
  const { url, anonKey } = publicSupabaseEnv();
  const portal = resolvePortal(
    requestHost(request.headers.get("x-forwarded-host"), request.headers.get("host")),
  );
  const { pathname } = request.nextUrl;

  const rewrite = rewritePath(portal, pathname);
  const target = request.nextUrl.clone();
  target.pathname = rewrite.kind === "rewrite" ? rewrite.path : `/${portal}/__not_found`;

  let response = NextResponse.rewrite(target, { request });
  // @supabase/ssr passes its anti-cache headers with the first cookie write only, and
  // `response` is rebuilt on every write, so keep them and re-apply each time.
  const authHeaders: Record<string, string> = {};

  const supabase = createServerClient(url, anonKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        Object.assign(authHeaders, headers);
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.rewrite(target, { request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, applySessionCookieOptions(options));
        }
        applyAuthResponseHeaders(response.headers, authHeaders);
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const redirectTo = (path: string) => {
    const redirectUrl = request.nextUrl.clone();
    const [p = "/", query] = path.split("?");
    redirectUrl.pathname = p;
    redirectUrl.search = query ? `?${query}` : "";
    const redirect = NextResponse.redirect(redirectUrl);
    // Carry over any refreshed/cleared auth cookies, and the headers that keep them uncached.
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    applyAuthResponseHeaders(redirect.headers, authHeaders);
    return redirect;
  };

  if (portal === "admin" && user) {
    const raw = request.cookies.get(ADMIN_ACTIVITY_COOKIE)?.value;
    const parsed = raw ? Number(raw) : null;
    const lastSeen = parsed !== null && Number.isFinite(parsed) ? parsed : null;
    const now = Date.now();
    const decision = adminIdleDecision(lastSeen, now);
    if (decision === "expired") {
      await supabase.auth.signOut({ scope: "local" });
      // Already on the sign-in page: serve it signed out rather than redirect to itself.
      if (pathname === "/login") {
        response.cookies.delete(ADMIN_ACTIVITY_COOKIE);
        return response;
      }
      const redirect = redirectTo("/login?reason=timeout");
      redirect.cookies.delete(ADMIN_ACTIVITY_COOKIE);
      return redirect;
    }
    if (decision === "refresh") {
      response.cookies.set(ADMIN_ACTIVITY_COOKIE, String(now), ADMIN_ACTIVITY_COOKIE_OPTIONS);
    }
  }

  // Cross-portal paths answer 404 for everyone; there is nothing behind them to protect.
  const isPublic =
    rewrite.kind === "not_found" ||
    pathname === "/login" ||
    (portal === "admin" && pathname === "/mfa");
  if (!user && !isPublic) return redirectTo("/login");

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/).*)"],
};

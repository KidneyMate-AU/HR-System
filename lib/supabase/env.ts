export function requireEnv(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export function publicSupabaseEnv() {
  return {
    url: requireEnv("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL),
    anonKey: requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  };
}

const THIRTY_DAYS_S = 2592000;

export const SESSION_COOKIE_OPTIONS = {
  maxAge: THIRTY_DAYS_S,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  httpOnly: true,
  path: "/",
};

type CookieOptionsIn = Record<string, unknown> & { maxAge?: number };

/** Forces our session cookie policy over what @supabase/ssr supplies. Keeps maxAge 0 (deletions). */
export function applySessionCookieOptions(options: CookieOptionsIn = {}) {
  const rest = { ...options };
  delete rest.domain;
  return {
    ...rest,
    maxAge: options.maxAge === 0 ? 0 : THIRTY_DAYS_S,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
  };
}

export const ADMIN_ACTIVITY_COOKIE_OPTIONS = {
  maxAge: THIRTY_DAYS_S,
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

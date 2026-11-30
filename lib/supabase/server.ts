import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { Database } from "../database.types";
import { applySessionCookieOptions, publicSupabaseEnv, SESSION_COOKIE_OPTIONS } from "./env";

export async function createServerSupabase(): Promise<SupabaseClient<Database>> {
  const { url, anonKey } = publicSupabaseEnv();
  const cookieStore = await cookies();
  return createServerClient<Database>(url, anonKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      // The second argument (Cache-Control no-store, Expires, Pragma) is not applied here:
      // next/headers offers no way to set response headers from a Server Component or
      // Server Action, only cookies. That is acceptable because every response that can
      // reach this path is dynamic: Next already sends dynamic pages with `Cache-Control:
      // private, no-cache, no-store, max-age=0, must-revalidate` and Server Action responses
      // with `no-cache, no-store, max-age=0, must-revalidate` (checked on 16.4.6). The proxy,
      // which handles most session refreshes, does apply these headers.
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, applySessionCookieOptions(options));
          }
        } catch {
          // Called from a Server Component; the proxy refreshes sessions instead.
        }
      },
    },
  });
}

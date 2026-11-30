import { createServiceRoleClient } from "../../lib/supabase/admin-config";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

/**
 * Test helpers that hold the service-role key delete and rewrite rows freely. Refuse to
 * run unless NEXT_PUBLIC_SUPABASE_URL points at a local Supabase, so a .env.local that
 * names the hosted project can never be wiped by a test run.
 */
export function assertLocalSupabaseUrl(url: string | undefined): string {
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set (.env.local).");
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error(`NEXT_PUBLIC_SUPABASE_URL is not a valid URL: ${url}`);
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `Refusing to run tests with the service-role key against ${host}: ` +
        "NEXT_PUBLIC_SUPABASE_URL must point at a local Supabase (127.0.0.1 or localhost).",
    );
  }
  return url;
}

/** A service-role client for the local Supabase only. */
export function localServiceClient() {
  const url = assertLocalSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set (.env.local).");
  return createServiceRoleClient(url, key);
}

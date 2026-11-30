import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Service-role client config shared by the server-only wrapper and the CLI scripts (no `server-only`). */
export function createServiceRoleClient(url: string, serviceRoleKey: string): SupabaseClient {
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

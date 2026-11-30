import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../database.types";
import { createServiceRoleClient } from "./admin-config";
import { publicSupabaseEnv, requireEnv } from "./env";

export function createAdminSupabase(): SupabaseClient<Database> {
  const { url } = publicSupabaseEnv();
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY", process.env.SUPABASE_SERVICE_ROLE_KEY);
  return createServiceRoleClient(url, serviceKey);
}

import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { isSupportedTimeZone, type SupportedTimeZone } from "@/lib/time/zones";

/** The org reporting zone (work dates, availability periods). Throws rather than guessing a zone. */
export async function getReportingTz(): Promise<SupportedTimeZone> {
  const { data, error } = await createAdminSupabase().from("org_settings").select("reporting_tz").eq("id", true).single();
  if (error) throw new Error(`Could not load the reporting time zone: ${error.message}`);
  if (!isSupportedTimeZone(data.reporting_tz)) throw new Error(`Unsupported reporting time zone: ${data.reporting_tz}`);
  return data.reporting_tz;
}

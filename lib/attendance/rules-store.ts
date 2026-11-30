import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { parseAttendanceRules, type AttendanceRules } from "@/lib/attendance/rules-config";

export async function getAttendanceRules(): Promise<AttendanceRules> {
  const supabase = await createServerSupabase();
  const { data } = await supabase.from("org_settings").select("attendance_rules").maybeSingle();
  return parseAttendanceRules(data?.attendance_rules);
}

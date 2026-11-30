import "server-only";
import { evaluateWorkday } from "@/lib/attendance/evaluate";
import { createAdminSupabase } from "@/lib/supabase/admin";

const BATCH = 200;

/** Re-evaluates the days flagged needs_evaluation (oldest first). Throws only if the list can't be read. */
export async function runAttendanceSweep(): Promise<{ evaluated: number; failed: number }> {
  const db = createAdminSupabase();
  const { data, error } = await db
    .from("attendance_days")
    .select("employee_id, work_date")
    .eq("needs_evaluation", true)
    .order("work_date")
    .limit(BATCH);
  if (error) throw new Error(`attendance sweep: ${error.message}`);
  let evaluated = 0;
  let failed = 0;
  for (const d of data) {
    try {
      await evaluateWorkday(db, d.employee_id, d.work_date);
      evaluated++;
    } catch {
      failed++;
    }
  }
  return { evaluated, failed };
}

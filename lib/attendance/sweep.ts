import "server-only";
import { EvaluationError, evaluateWorkday } from "@/lib/attendance/evaluate";
import { createAdminSupabase } from "@/lib/supabase/admin";

const MAX_DAYS = 50;
const BUDGET_MS = 8_000;

/**
 * Re-evaluates the days flagged needs_evaluation (oldest first), stopping after about 8 seconds
 * or 50 days, so the tick stays inside a scheduled function's limit. A failed day stays flagged
 * for the next tick. Throws only if the list can't be read.
 */
export async function runAttendanceSweep(): Promise<{ evaluated: number; failed: number }> {
  const started = Date.now();
  const db = createAdminSupabase();
  const { data, error } = await db
    .from("attendance_days")
    .select("employee_id, work_date")
    .eq("needs_evaluation", true)
    .order("work_date")
    .limit(MAX_DAYS);
  if (error) throw new Error(`attendance sweep: ${error.message}`);
  let evaluated = 0;
  let failed = 0;
  for (const d of data) {
    if (Date.now() - started > BUDGET_MS) break;
    try {
      if (await evaluateWorkday(db, d.employee_id, d.work_date)) evaluated++;
    } catch (e) {
      failed++;
      // Ids and the code only: error messages can carry row data.
      console.error("attendance evaluation failed", { employeeId: d.employee_id, workDate: d.work_date, code: e instanceof EvaluationError ? e.code : "unknown" });
    }
  }
  return { evaluated, failed };
}

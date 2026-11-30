import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { evaluateDay } from "@/lib/attendance/rules";
import { parseAttendanceRules } from "@/lib/attendance/rules-config";

/**
 * Evaluates one employee-day and records a new version. `client` must be the service client.
 * The flag is cleared before the data is read, so a punch that lands mid-way re-flags the day;
 * on failure it is restored.
 */
export async function evaluateWorkday(client: SupabaseClient<Database>, employeeId: string, workDate: string): Promise<void> {
  const flag = (v: boolean) =>
    client.from("attendance_days").update({ needs_evaluation: v }).eq("employee_id", employeeId).eq("work_date", workDate);
  const fail = async (error: { message: string }): Promise<never> => {
    await flag(true);
    throw new Error(`evaluateWorkday: ${error.message}`);
  };

  const cleared = await flag(false);
  if (cleared.error) throw new Error(`evaluateWorkday: ${cleared.error.message}`);

  const [shifts, windows, settings] = await Promise.all([
    client.from("shifts").select("id, clock_on_at, clock_off_at, explanation_outstanding, breaks(start_at, end_at)")
      .eq("employee_id", employeeId).eq("work_date", workDate),
    client.from("effective_availability").select("starts_at, ends_at").eq("employee_id", employeeId).eq("work_date", workDate),
    client.from("org_settings").select("attendance_rules").maybeSingle(),
  ]);
  for (const r of [shifts, windows, settings]) if (r.error) return fail(r.error);

  const ev = evaluateDay({
    shifts: (shifts.data ?? []).map((s) => ({
      clockOnAt: new Date(s.clock_on_at),
      clockOffAt: s.clock_off_at ? new Date(s.clock_off_at) : null,
      explanationOutstanding: s.explanation_outstanding,
      breaks: s.breaks.map((b) => ({ startAt: new Date(b.start_at), endAt: b.end_at ? new Date(b.end_at) : null })),
    })),
    windows: (windows.data ?? []).map((w) => ({ startsAt: new Date(w.starts_at!), endsAt: new Date(w.ends_at!) })),
    rules: parseAttendanceRules(settings.data?.attendance_rules),
    now: new Date(),
  });

  // A date the person marked unavailable (approved, only unavailable markers) but worked on fails coverage.
  if (!windows.data?.length && shifts.data?.length) {
    const { data: sub } = await client.from("availability_submissions").select("id")
      .eq("employee_id", employeeId).eq("status", "approved").lte("period_start", workDate).gte("period_end", workDate)
      .order("reviewed_at", { ascending: false }).order("created_at", { ascending: false }).limit(1).maybeSingle();
    const { data: marker } = sub
      ? await client.from("availability_windows").select("id").eq("submission_id", sub.id).eq("work_date", workDate).eq("unavailable", true).limit(1)
      : { data: null };
    if (marker?.length) ev.ruleResults.push({ rule: "coverage", passed: false, detail: "Worked on a day marked unavailable" });
  }

  const { error } = await client.rpc("record_attendance_evaluation", {
    p_employee: employeeId,
    p_date: workDate,
    p_status: ev.status,
    p_scheduled_min: ev.scheduledMin,
    p_net_min: ev.netMin,
    p_break_min: ev.breakMin,
    p_results: ev.ruleResults as unknown as Json,
  });
  if (error) return fail(error);
}

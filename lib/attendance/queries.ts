import type { Database } from "@/lib/database.types";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { workDateFor } from "@/lib/time/work-date";
import { isSupportedTimeZone } from "@/lib/time/zones";

export type DayStatus = Database["public"]["Enums"]["attendance_day_status"];
export type Outstanding = { shiftId: string; kind: "clock_on" | "clock_off"; workDate: string };
export type HistoryRow = { workDate: string; status: DayStatus; netMin: number | null; breakMin: number | null; approvalMode: "auto" | "manual" | null };
export type AttendanceSnapshot = {
  today: string;
  state: "off" | "working" | "on_break";
  shiftId: string | null;
  clockOnAt: string | null;
  breakStartAt: string | null;
  /** Net work and break milliseconds today, as at the moment the server rendered. */
  netMs: number;
  breakMs: number;
  todayWindows: { startsAt: string; endsAt: string }[];
  outstanding: Outstanding[];
};

export async function getAttendanceSnapshot(userId: string): Promise<AttendanceSnapshot> {
  const supabase = await createServerSupabase();
  const { data: org } = await supabase.from("org_settings").select("reporting_tz").maybeSingle();
  const now = Date.now();
  const today = workDateFor(new Date(now), isSupportedTimeZone(org?.reporting_tz) ? org.reporting_tz : "Australia/Melbourne");

  const [shifts, windows, flagged] = await Promise.all([
    supabase.from("shifts").select("id, clock_on_at, clock_off_at, breaks(start_at, end_at)").eq("employee_id", userId).eq("work_date", today),
    supabase.from("effective_availability").select("starts_at, ends_at").eq("employee_id", userId).eq("work_date", today).order("starts_at"),
    supabase.from("shifts").select("id, work_date, clock_off_at, clock_on_explanation, clock_off_explanation").eq("employee_id", userId).eq("explanation_outstanding", true),
  ]);
  for (const r of [shifts, windows, flagged]) if (r.error) throw new Error(`attendance snapshot: ${r.error.message}`);

  let netMs = 0;
  let breakMs = 0;
  let open: { id: string; clockOnAt: string; breakStartAt: string | null } | null = null;
  for (const s of shifts.data ?? []) {
    const end = s.clock_off_at ? Date.parse(s.clock_off_at) : now;
    let shiftBreak = 0;
    let breakStartAt: string | null = null;
    for (const b of s.breaks) {
      shiftBreak += (b.end_at ? Date.parse(b.end_at) : now) - Date.parse(b.start_at);
      if (!b.end_at) breakStartAt = b.start_at;
    }
    netMs += end - Date.parse(s.clock_on_at) - shiftBreak;
    breakMs += shiftBreak;
    if (!s.clock_off_at) open = { id: s.id, clockOnAt: s.clock_on_at, breakStartAt };
  }

  // Which punch needed the explanation is only recorded in the idempotency log (service-only).
  const outstanding: Outstanding[] = [];
  if (flagged.data?.length) {
    const { data: events } = await createAdminSupabase().from("attendance_events").select("result").eq("employee_id", userId)
      .in("result->>shiftId", flagged.data.map((s) => s.id));
    const needed = new Set((events ?? []).map((e) => {
      const r = e.result as { shiftId?: string; explanationRequired?: string | null };
      return r.explanationRequired ? `${r.shiftId}:${r.explanationRequired}` : "";
    }));
    for (const s of flagged.data) {
      if (needed.has(`${s.id}:clock_on`) && !s.clock_on_explanation) outstanding.push({ shiftId: s.id, kind: "clock_on", workDate: s.work_date });
      if (needed.has(`${s.id}:clock_off`) && !s.clock_off_explanation) outstanding.push({ shiftId: s.id, kind: "clock_off", workDate: s.work_date });
    }
  }

  return {
    today,
    state: !open ? "off" : open.breakStartAt ? "on_break" : "working",
    shiftId: open?.id ?? null,
    clockOnAt: open?.clockOnAt ?? null,
    breakStartAt: open?.breakStartAt ?? null,
    netMs: Math.max(0, netMs),
    breakMs,
    todayWindows: (windows.data ?? []).map((w) => ({ startsAt: w.starts_at!, endsAt: w.ends_at! })),
    outstanding,
  };
}

export async function getAttendanceHistory(userId: string): Promise<HistoryRow[]> {
  const supabase = await createServerSupabase();
  const { data: days, error } = await supabase.from("attendance_days").select("work_date, status, current_version_id")
    .eq("employee_id", userId).order("work_date", { ascending: false }).limit(14);
  if (error) throw new Error(`attendance history: ${error.message}`);
  const ids = (days ?? []).flatMap((d) => (d.current_version_id ? [d.current_version_id] : []));
  const { data: versions, error: vErr } = ids.length
    ? await supabase.from("attendance_day_versions").select("id, net_min, break_min, approval_mode").in("id", ids)
    : { data: [], error: null };
  if (vErr) throw new Error(`attendance history: ${vErr.message}`);
  const byId = new Map((versions ?? []).map((v) => [v.id, v]));
  return (days ?? []).map((d) => {
    const v = d.current_version_id ? byId.get(d.current_version_id) : undefined;
    return {
      workDate: d.work_date, status: d.status, netMin: v?.net_min ?? null, breakMin: v?.break_min ?? null,
      approvalMode: (v?.approval_mode as "auto" | "manual" | null | undefined) ?? null,
    };
  });
}

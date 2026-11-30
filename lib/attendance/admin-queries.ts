import "server-only";
import type { RuleResult } from "@/lib/attendance/rules";
import type { Database } from "@/lib/database.types";
import { createServerSupabase } from "@/lib/supabase/server";
import { workDateFor } from "@/lib/time/work-date";
import { formatInZone, isSupportedTimeZone, type SupportedTimeZone } from "@/lib/time/zones";

export type DayStatus = Database["public"]["Enums"]["attendance_day_status"];
type Person = "employee" | "contractor";

async function reportingTz(): Promise<SupportedTimeZone> {
  const supabase = await createServerSupabase();
  const { data } = await supabase.from("org_settings").select("reporting_tz").maybeSingle();
  return isSupportedTimeZone(data?.reporting_tz) ? data.reporting_tz : "Australia/Melbourne";
}

const hhmm = (iso: string | null, tz: SupportedTimeZone) => (iso ? formatInZone(new Date(iso), tz, "HH:mm") : null);

export type LiveRow = {
  employeeId: string; name: string; personType: Person; today: string;
  state: "working" | "on_break" | "off" | "not_clocked_on";
  clockOn: string | null; breakSince: string | null; dayStatus: DayStatus | null;
};

/** Every active person with today's punch state (open shifts from earlier days included). */
export async function getLiveRows(displayTz: SupportedTimeZone): Promise<LiveRow[]> {
  const supabase = await createServerSupabase();
  const today = workDateFor(new Date(), await reportingTz());
  const [people, shifts, days] = await Promise.all([
    supabase.from("employees").select("id, engagement_type, app_users!inner(full_name, status)").eq("app_users.status", "active"),
    supabase.from("shifts").select("employee_id, work_date, clock_on_at, clock_off_at, breaks(start_at, end_at)")
      .or(`work_date.eq.${today},clock_off_at.is.null`).order("clock_on_at"),
    supabase.from("attendance_days").select("employee_id, status").eq("work_date", today),
  ]);
  for (const r of [people, shifts, days]) if (r.error) throw new Error(`Could not load attendance: ${r.error.message}`);
  const status = new Map((days.data ?? []).map((d) => [d.employee_id, d.status]));
  return (people.data ?? []).map((p) => {
    const mine = (shifts.data ?? []).filter((s) => s.employee_id === p.id);
    const open = mine.find((s) => !s.clock_off_at);
    const brk = open?.breaks.find((b) => !b.end_at);
    const last = open ?? mine[mine.length - 1];
    return {
      employeeId: p.id, name: p.app_users?.full_name ?? "Unknown", personType: p.engagement_type, today,
      state: brk ? "on_break" : open ? "working" : mine.length ? "off" : "not_clocked_on",
      clockOn: hhmm(last?.clock_on_at ?? null, displayTz), breakSince: hhmm(brk?.start_at ?? null, displayTz),
      dayStatus: status.get(p.id) ?? null,
    } satisfies LiveRow;
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getOverviewCounts(): Promise<{ working: number; onBreak: number; exceptions: number }> {
  const supabase = await createServerSupabase();
  const [open, exc] = await Promise.all([
    supabase.from("shifts").select("id, breaks(end_at)").is("clock_off_at", null),
    supabase.from("attendance_days").select("employee_id", { count: "exact", head: true }).in("status", ["pending_review", "incomplete"]),
  ]);
  if (open.error || exc.error) throw new Error("Could not load attendance counts.");
  const onBreak = (open.data ?? []).filter((s) => s.breaks.some((b) => !b.end_at)).length;
  return { working: (open.data ?? []).length - onBreak, onBreak, exceptions: exc.count ?? 0 };
}

export type DayDetailData = {
  employeeId: string; date: string; name: string; personType: Person; status: DayStatus; needsEvaluation: boolean;
  scheduledMin: number | null; netMin: number | null; breakMin: number | null; results: RuleResult[];
  officialApprovedAt: string | null; officialNetMin: number | null;
  windows: string[];
  shifts: { id: string; clockOn: string; clockOff: string | null; explanations: string[];
    breaks: { id: string; start: string; end: string | null }[] }[];
  corrections: { id: string; what: string; before: string; after: string; actor: string; at: string; reason: string }[];
};

const FIELD_LABEL: Record<string, string> = { clock_on_at: "Clock on", clock_off_at: "Clock off", start_at: "Break start", end_at: "Break end" };

type Pair = { employeeId: string; date: string };
const key = (e: string, d: string) => `${e}|${d}`;

/** Loads many days with one query per table, then assembles them in memory. */
async function loadDays(pairs: Pair[], tz: SupportedTimeZone): Promise<DayDetailData[]> {
  if (!pairs.length) return [];
  const supabase = await createServerSupabase();
  const ids = [...new Set(pairs.map((p) => p.employeeId))];
  const dates = [...new Set(pairs.map((p) => p.date))];
  const wanted = new Set(pairs.map((p) => key(p.employeeId, p.date)));
  const [days, people, versions, shifts, windows] = await Promise.all([
    supabase.from("attendance_days").select("*").in("employee_id", ids).in("work_date", dates),
    supabase.from("employees").select("id, engagement_type, app_users!inner(full_name)").in("id", ids),
    supabase.from("attendance_day_versions").select("*").in("employee_id", ids).in("work_date", dates).order("evaluated_at"),
    supabase.from("shifts").select("id, employee_id, work_date, clock_on_at, clock_off_at, clock_on_explanation, clock_off_explanation, breaks(id, start_at, end_at)")
      .in("employee_id", ids).in("work_date", dates).order("clock_on_at"),
    supabase.from("effective_availability").select("employee_id, work_date, starts_at, ends_at").in("employee_id", ids).in("work_date", dates).order("starts_at"),
  ]);
  for (const r of [days, people, versions, shifts, windows]) if (r.error) throw new Error(`Could not load attendance days: ${r.error.message}`);
  const inPairs = <T extends { employee_id: string; work_date: string | null }>(r: T) => !!r.work_date && wanted.has(key(r.employee_id, r.work_date));
  const shiftRows = (shifts.data ?? []).filter(inPairs);
  const shiftIds = shiftRows.map((s) => s.id);
  const corr = shiftIds.length
    ? await supabase.from("attendance_corrections").select("id, shift_id, field, before_value, after_value, reason, actor_id, created_at").in("shift_id", shiftIds).order("created_at")
    : { data: [], error: null };
  if (corr.error) throw new Error(`Could not load corrections: ${corr.error.message}`);
  const actorIds = [...new Set((corr.data ?? []).map((c) => c.actor_id))];
  const actors = actorIds.length ? await supabase.from("app_users").select("id, full_name").in("id", actorIds) : { data: [] };
  const actorName = new Map((actors.data ?? []).map((a) => [a.id, a.full_name]));
  const person = new Map((people.data ?? []).map((p) => [p.id, p]));
  const fmt = (iso: string | null) => (iso ? formatInZone(new Date(iso), tz, "d MMM HH:mm") : "none");

  return (days.data ?? []).filter(inPairs).map((day): DayDetailData => {
    const mine = <T extends { employee_id: string | null; work_date: string | null }>(r: T) => r.employee_id === day.employee_id && r.work_date === day.work_date;
    const vs = (versions.data ?? []).filter(mine);
    const cur = vs.find((v) => v.id === day.current_version_id);
    const official = [...vs].reverse().find((v) => v.approved_at);
    const dayShifts = shiftRows.filter(mine);
    const p = person.get(day.employee_id);
    return {
      employeeId: day.employee_id, date: day.work_date, name: p?.app_users?.full_name ?? "Unknown", personType: p?.engagement_type ?? "employee",
      status: day.status, needsEvaluation: day.needs_evaluation,
      scheduledMin: cur?.scheduled_min ?? null, netMin: cur?.net_min ?? null, breakMin: cur?.break_min ?? null,
      results: (cur?.rule_results ?? []) as unknown as RuleResult[],
      officialApprovedAt: official?.approved_at ?? null, officialNetMin: official?.net_min ?? null,
      windows: (windows.data ?? []).filter(mine).map((w) => `${hhmm(w.starts_at, tz)} to ${hhmm(w.ends_at, tz)}`),
      shifts: dayShifts.map((s) => ({
        id: s.id, clockOn: s.clock_on_at, clockOff: s.clock_off_at,
        explanations: [s.clock_on_explanation && `Clock on: ${s.clock_on_explanation}`, s.clock_off_explanation && `Clock off: ${s.clock_off_explanation}`].filter((x): x is string => !!x),
        breaks: s.breaks.map((b) => ({ id: b.id, start: b.start_at, end: b.end_at })).sort((a, b) => a.start.localeCompare(b.start)),
      })),
      corrections: (corr.data ?? []).filter((c) => dayShifts.some((s) => s.id === c.shift_id)).map((c) => ({
        id: c.id, what: FIELD_LABEL[c.field] ?? c.field, before: fmt(c.before_value), after: fmt(c.after_value),
        actor: actorName.get(c.actor_id) ?? "Unknown", at: fmt(c.created_at), reason: c.reason,
      })),
    };
  });
}

export async function getDayDetail(employeeId: string, date: string, tz: SupportedTimeZone): Promise<DayDetailData | null> {
  return (await loadDays([{ employeeId, date }], tz))[0] ?? null;
}

export const EXCEPTION_CAP = 100;

/** Oldest first, capped; `capped` is true when more days are waiting than shown. */
export async function getExceptionDays(tz: SupportedTimeZone): Promise<{ days: DayDetailData[]; capped: boolean }> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("attendance_days").select("employee_id, work_date")
    .in("status", ["pending_review", "incomplete"]).order("work_date").limit(EXCEPTION_CAP + 1);
  if (error) throw new Error(`Could not load exceptions: ${error.message}`);
  const rows = data ?? [];
  const days = await loadDays(rows.slice(0, EXCEPTION_CAP).map((d) => ({ employeeId: d.employee_id, date: d.work_date })), tz);
  return { days: days.sort((a, b) => a.date.localeCompare(b.date)), capped: rows.length > EXCEPTION_CAP };
}

export type WaitingRow = { employeeId: string; date: string; name: string; status: DayStatus };

/** Rejected and correction-requested days from the last 30 days. */
export async function getWaitingDays(): Promise<WaitingRow[]> {
  const supabase = await createServerSupabase();
  const since = workDateFor(new Date(Date.now() - 30 * 86400000), await reportingTz());
  const { data, error } = await supabase.from("attendance_days").select("employee_id, work_date, status")
    .in("status", ["rejected", "correction_requested"]).gte("work_date", since).order("work_date", { ascending: false }).limit(200);
  if (error) throw new Error(`Could not load days: ${error.message}`);
  const ids = [...new Set((data ?? []).map((d) => d.employee_id))];
  const names = ids.length ? await supabase.from("app_users").select("id, full_name").in("id", ids) : { data: [] };
  const nameOf = new Map((names.data ?? []).map((n) => [n.id, n.full_name]));
  return (data ?? []).map((d) => ({ employeeId: d.employee_id, date: d.work_date, name: nameOf.get(d.employee_id) ?? "Unknown", status: d.status }));
}

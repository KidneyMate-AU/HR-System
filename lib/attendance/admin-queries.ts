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

export async function getDayDetail(employeeId: string, date: string, tz: SupportedTimeZone): Promise<DayDetailData | null> {
  const supabase = await createServerSupabase();
  const { data: day, error } = await supabase.from("attendance_days").select("*").eq("employee_id", employeeId).eq("work_date", date).maybeSingle();
  if (error) throw new Error(`Could not load the day: ${error.message}`);
  if (!day) return null;
  const [person, versions, shifts, windows] = await Promise.all([
    supabase.from("employees").select("engagement_type, app_users!inner(full_name)").eq("id", employeeId).single(),
    supabase.from("attendance_day_versions").select("*").eq("employee_id", employeeId).eq("work_date", date).order("evaluated_at"),
    supabase.from("shifts").select("id, clock_on_at, clock_off_at, clock_on_explanation, clock_off_explanation, breaks(id, start_at, end_at)")
      .eq("employee_id", employeeId).eq("work_date", date).order("clock_on_at"),
    supabase.from("effective_availability").select("starts_at, ends_at").eq("employee_id", employeeId).eq("work_date", date).order("starts_at"),
  ]);
  for (const r of [person, versions, shifts, windows]) if (r.error) throw new Error(`Could not load the day: ${r.error.message}`);
  const shiftIds = (shifts.data ?? []).map((s) => s.id);
  const corr = shiftIds.length
    ? await supabase.from("attendance_corrections").select("id, field, before_value, after_value, reason, actor_id, created_at").in("shift_id", shiftIds).order("created_at")
    : { data: [], error: null };
  if (corr.error) throw new Error(`Could not load corrections: ${corr.error.message}`);
  const actorIds = [...new Set((corr.data ?? []).map((c) => c.actor_id))];
  const actors = actorIds.length ? await supabase.from("app_users").select("id, full_name").in("id", actorIds) : { data: [] };
  const actorName = new Map((actors.data ?? []).map((a) => [a.id, a.full_name]));
  const cur = (versions.data ?? []).find((v) => v.id === day.current_version_id);
  const official = [...(versions.data ?? [])].reverse().find((v) => v.approved_at);
  const fmt = (iso: string | null) => (iso ? formatInZone(new Date(iso), tz, "d MMM HH:mm") : "none");
  return {
    employeeId, date, name: person.data?.app_users?.full_name ?? "Unknown", personType: person.data?.engagement_type ?? "employee",
    status: day.status, needsEvaluation: day.needs_evaluation,
    scheduledMin: cur?.scheduled_min ?? null, netMin: cur?.net_min ?? null, breakMin: cur?.break_min ?? null,
    results: (cur?.rule_results ?? []) as unknown as RuleResult[],
    officialApprovedAt: official?.approved_at ?? null, officialNetMin: official?.net_min ?? null,
    windows: (windows.data ?? []).map((w) => `${hhmm(w.starts_at, tz)} to ${hhmm(w.ends_at, tz)}`),
    shifts: (shifts.data ?? []).map((s) => ({
      id: s.id, clockOn: s.clock_on_at, clockOff: s.clock_off_at,
      explanations: [s.clock_on_explanation && `Clock on: ${s.clock_on_explanation}`, s.clock_off_explanation && `Clock off: ${s.clock_off_explanation}`].filter((x): x is string => !!x),
      breaks: s.breaks.map((b) => ({ id: b.id, start: b.start_at, end: b.end_at })).sort((a, b) => a.start.localeCompare(b.start)),
    })),
    corrections: (corr.data ?? []).map((c) => ({
      id: c.id, what: FIELD_LABEL[c.field] ?? c.field, before: fmt(c.before_value), after: fmt(c.after_value),
      actor: actorName.get(c.actor_id) ?? "Unknown", at: fmt(c.created_at), reason: c.reason,
    })),
  };
}

export async function getExceptionDays(tz: SupportedTimeZone): Promise<DayDetailData[]> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("attendance_days").select("employee_id, work_date")
    .in("status", ["pending_review", "incomplete"]).order("work_date");
  if (error) throw new Error(`Could not load exceptions: ${error.message}`);
  const all = await Promise.all((data ?? []).map((d) => getDayDetail(d.employee_id, d.work_date, tz)));
  return all.filter((d): d is DayDetailData => !!d);
}

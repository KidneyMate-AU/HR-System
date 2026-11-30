import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { isSupportedTimeZone, formatInZone, type SupportedTimeZone } from "@/lib/time/zones";
import type { Database } from "@/lib/database.types";

export type AvailabilityStatus = Database["public"]["Enums"]["availability_status"];
export type DayView = { date: string; unavailable: boolean; windows: { start: string; end: string }[] };
export type SubmissionView = {
  id: string;
  periodStart: string;
  periodEnd: string;
  entryTz: SupportedTimeZone;
  status: AvailabilityStatus;
  reviewReason: string | null;
  createdAt: string;
  requestId: string | null;
  /** Per entry-zone date, in entry-zone wall-clock time. */
  days: DayView[];
};
export type OpenRequest = { id: string; periodStart: string; periodEnd: string; message: string | null };

type Raw = {
  id: string; period_start: string; period_end: string; entry_tz: string; status: AvailabilityStatus;
  review_reason: string | null; created_at: string; request_id: string | null;
  availability_windows: { work_date: string; starts_at: string | null; ends_at: string | null; unavailable: boolean }[];
};
const COLS = "id, period_start, period_end, entry_tz, status, review_reason, created_at, request_id, availability_windows(work_date, starts_at, ends_at, unavailable)";

/** Windows are stored as instants; show them as dates and times in the zone they were entered in. */
export function toSubmissionView(r: Raw): SubmissionView {
  const tz: SupportedTimeZone = isSupportedTimeZone(r.entry_tz) ? r.entry_tz : "Australia/Melbourne";
  const byDate = new Map<string, DayView>();
  for (const w of r.availability_windows) {
    const date = w.starts_at ? formatInZone(new Date(w.starts_at), tz, "yyyy-MM-dd") : w.work_date;
    const d = byDate.get(date) ?? { date, unavailable: false, windows: [] };
    if (w.unavailable || !w.starts_at || !w.ends_at) d.unavailable = true;
    else d.windows.push({ start: formatInZone(new Date(w.starts_at), tz, "HH:mm"), end: formatInZone(new Date(w.ends_at), tz, "HH:mm") });
    byDate.set(date, d);
  }
  const days = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  days.forEach((d) => d.windows.sort((a, b) => a.start.localeCompare(b.start)));
  return { id: r.id, periodStart: r.period_start, periodEnd: r.period_end, entryTz: tz, status: r.status,
    reviewReason: r.review_reason, createdAt: r.created_at, requestId: r.request_id, days };
}

/** My submissions, newest first, plus the admin requests I have not answered yet. */
export async function getMyAvailability(userId: string): Promise<{ submissions: SubmissionView[]; openRequests: OpenRequest[] }> {
  const supabase = await createServerSupabase();
  const [subs, reqs] = await Promise.all([
    supabase.from("availability_submissions").select(COLS).eq("employee_id", userId).order("created_at", { ascending: false }),
    supabase.from("availability_requests").select("id, period_start, period_end, message").order("period_start"),
  ]);
  if (subs.error) throw new Error(`Could not load availability: ${subs.error.message}`);
  if (reqs.error) throw new Error(`Could not load availability requests: ${reqs.error.message}`);
  const submissions = (subs.data as Raw[]).map(toSubmissionView);
  const answered = new Set(submissions.map((s) => s.requestId));
  return {
    submissions,
    openRequests: reqs.data.filter((r) => !answered.has(r.id)).map((r) => ({
      id: r.id, periodStart: r.period_start, periodEnd: r.period_end, message: r.message })),
  };
}

export type ReviewItem = { submission: SubmissionView; personName: string; personType: "employee" | "contractor"; current: DayView[] };

/** Pending submissions with the currently effective availability for the same dates (latest approved wins). */
export async function getPendingReviews(): Promise<ReviewItem[]> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("availability_submissions")
    .select(`${COLS}, employee_id, employees(engagement_type)`).eq("status", "pending").order("created_at");
  if (error) throw new Error(`Could not load submissions: ${error.message}`);
  const rows = data as unknown as (Raw & { employee_id: string; employees: { engagement_type: "employee" | "contractor" } | null })[];
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((r) => r.employee_id))];
  const [names, eff] = await Promise.all([
    supabase.from("app_users").select("id, full_name").in("id", ids),
    supabase.from("effective_availability").select("employee_id, work_date, starts_at, ends_at").in("employee_id", ids),
  ]);
  const nameOf = new Map((names.data ?? []).map((n) => [n.id, n.full_name]));
  return rows.map((r) => {
    const submission = toSubmissionView(r);
    const byDate = new Map<string, DayView>();
    for (const e of (eff.data ?? []).filter((x) => x.employee_id === r.employee_id && x.starts_at && x.ends_at && x.work_date
      && x.work_date >= r.period_start && x.work_date <= r.period_end)) {
      const d = byDate.get(e.work_date!) ?? { date: e.work_date!, unavailable: false, windows: [] };
      d.windows.push({ start: formatInZone(new Date(e.starts_at!), submission.entryTz, "HH:mm"), end: formatInZone(new Date(e.ends_at!), submission.entryTz, "HH:mm") });
      byDate.set(d.date, d);
    }
    return { submission, personName: nameOf.get(r.employee_id) ?? "Unknown",
      personType: r.employees?.engagement_type ?? "employee", current: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)) };
  });
}

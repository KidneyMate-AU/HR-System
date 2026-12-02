import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import { getReportingTz } from "@/lib/settings/reporting-tz";
import { zonedTimeToUtc } from "@/lib/time/work-date";

/** The jsonb service_statement() returns. Money, rates and hours are SQL strings; minutes are integers. */
export type Statement = {
  period: { start: string; end: string };
  currency: string | null;
  terms: Array<{
    id: string;
    effective_from: string;
    method: string;
    monthly_fee: string | null;
    hourly_rate: string | null;
    currency: string;
    monthly_target_hours: string | null;
    weekly_target_hours: string | null;
    target_basis: string;
    additional_hours_policy: string;
    additional_rate: string | null;
    reimbursements_allowed: boolean;
    payment_terms_days: number | null;
  }>;
  target_hours: string | null;
  minutes: { recorded: number; approved: number; pending: number; disputed: number; breaks: number };
  approved_hours: string;
  additional_hours: string;
  days: Array<{ work_date: string; status: string; net_min: number | null; break_min: number | null }>;
  exceptions: Array<{ work_date: string; status: string }>;
  lines: Array<{ kind: string; term_id: string; description: string; hours: string; rate: string | null; amount: string }>;
  total: string;
  warnings: string[];
};

export type StatementWithWork = {
  statement: Statement;
  workUpdates: Array<{ id: string; workDate: string; status: string; title: string }>;
  tasks: Array<{ id: string; title: string; completedOn: string }>;
};

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** First and last day of a "YYYY-MM" calendar month. */
export function monthBounds(month: string): { start: string; end: string; next: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const next = new Date(Date.UTC(y, m, 1));
  return { start: `${month}-01`, end: iso(new Date(Date.UTC(y, m, 0))), next: iso(next) };
}

/** Statement for one calendar month, plus the work updates and completed tasks, all read through the caller's RLS. */
export async function getStatement(employeeId: string, month: string): Promise<StatementWithWork> {
  if (!MONTH_RE.test(month)) throw new Error("Invalid month.");
  const { start, end } = monthBounds(month);
  const db = await createServerSupabase();
  const [stmt, work] = await Promise.all([
    db.rpc("service_statement", { p_employee: employeeId, p_start: start, p_end: end }),
    getPeriodWork(employeeId, month),
  ]);
  if (stmt.error) throw new Error(`Could not load the statement: ${stmt.error.message}`);
  return { statement: stmt.data as unknown as Statement, ...work };
}

/** The month's work updates and completed tasks (live; invoices pair them with a frozen statement). */
export async function getPeriodWork(employeeId: string, month: string): Promise<Omit<StatementWithWork, "statement">> {
  if (!MONTH_RE.test(month)) throw new Error("Invalid month.");
  const { start, end, next } = monthBounds(month);
  const db = await createServerSupabase();
  const tz = await getReportingTz();
  const [wu, tasks] = await Promise.all([
    db.from("work_updates").select("id, work_date, status, summary").eq("employee_id", employeeId).gte("work_date", start).lte("work_date", end).order("work_date"),
    db
      .from("tasks")
      .select("id, title, updated_at")
      .eq("assignee_employee_id", employeeId)
      .eq("status", "completed")
      .gte("updated_at", zonedTimeToUtc(start, "00:00", tz).toISOString())
      .lt("updated_at", zonedTimeToUtc(next, "00:00", tz).toISOString())
      .order("updated_at"),
  ]);
  if (wu.error) throw new Error(`Could not load work updates: ${wu.error.message}`);
  if (tasks.error) throw new Error(`Could not load tasks: ${tasks.error.message}`);
  return {
    // Work updates have no title; the first line of the summary stands in.
    workUpdates: wu.data.map((w) => ({ id: w.id, workDate: w.work_date, status: w.status, title: (w.summary.split("\n")[0] ?? "").slice(0, 90) || "(no summary)" })),
    // shortcut: tasks keep no completed_at, so updated_at of a completed task is its completion date; upgrade if completed tasks get edited later.
    tasks: tasks.data.map((t) => ({ id: t.id, title: t.title, completedOn: t.updated_at })),
  };
}

/** The current month and the 11 before it, newest first. */
export function recentMonths(current: string): string[] {
  const [y, m] = current.split("-").map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
}

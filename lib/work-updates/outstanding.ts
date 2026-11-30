import type { Database } from "@/lib/database.types";

type WorkUpdateStatus = Database["public"]["Enums"]["work_update_status"];
export type OutstandingDay = { date: string; label: "not submitted" | "pending" | "changes requested" };

export const LOOKBACK_DAYS = 14;

/** `yyyy-MM-dd` minus n days (calendar arithmetic, no zone involved). */
export function minusDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
}

/**
 * A work date is outstanding when the person worked it (a completed shift) or it was approved,
 * and the work update is missing, pending or has changes requested. Newest first.
 */
export function outstandingWorkDates(i: {
  today: string;
  workedDates: Iterable<string>;
  approvedDates: Iterable<string>;
  updates: { workDate: string; status: WorkUpdateStatus }[];
}): OutstandingDay[] {
  const from = minusDays(i.today, LOOKBACK_DAYS);
  const status = new Map(i.updates.map((u) => [u.workDate, u.status]));
  const dates = new Set([...i.workedDates, ...i.approvedDates].filter((d) => d >= from && d <= i.today));
  return [...dates].sort().reverse().flatMap((date): OutstandingDay[] => {
    const s = status.get(date);
    if (s === undefined) return [{ date, label: "not submitted" }];
    if (s === "pending") return [{ date, label: "pending" }];
    if (s === "changes_requested") return [{ date, label: "changes requested" }];
    return [];
  });
}

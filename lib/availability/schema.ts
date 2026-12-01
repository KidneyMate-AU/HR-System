import { z } from "zod";
import { SUPPORTED_TIMEZONES, type SupportedTimeZone } from "@/lib/time/zones";
import { workDateFor, zonedTimeToUtc } from "@/lib/time/work-date";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar date: round-trips through Date.UTC (rejects 2026-02-31). */
function utcMs(date: string): number | null {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d);
  return new Date(t).toISOString().slice(0, 10) === date ? t : null;
}

const hhmm = z.string().regex(HHMM, "Use HH:mm.");

const windowSchema = z.object({ start: hhmm, end: hhmm });
const daySchema = z.object({
  date: z.string().regex(DATE),
  unavailable: z.boolean(),
  windows: z.array(windowSchema).max(8, "At most 8 windows a day."),
});

/** What a person enters: per date, windows in the entry zone's wall-clock time (or "unavailable"). */
export const availabilitySchema = z
  .object({
    periodStart: z.string().regex(DATE),
    periodEnd: z.string().regex(DATE),
    entryTz: z.enum(SUPPORTED_TIMEZONES.map((z) => z.id) as [SupportedTimeZone, ...SupportedTimeZone[]]),
    requestId: z.string().uuid().nullable(),
    days: z.array(daySchema).max(14),
  })
  .superRefine((v, ctx) => {
    const bad = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    const a = utcMs(v.periodStart);
    const b = utcMs(v.periodEnd);
    if (a === null || b === null) return bad(["periodStart"], "Use real calendar dates.");
    const len = Math.round((b - a) / 86400000) + 1;
    if (v.requestId ? len !== 14 : len !== 7 || new Date(a).getUTCDay() !== 1) {
      return bad(["periodEnd"], v.requestId ? "A requested period is exactly 14 days." : "A period is exactly one week, Monday to Sunday.");
    }
    const seen = new Set(v.days.map((d) => d.date));
    const expected = Array.from({ length: len }, (_, i) => new Date(a + i * 86400000).toISOString().slice(0, 10));
    if (seen.size !== v.days.length || expected.some((e) => !seen.has(e)) || v.days.some((d) => !expected.includes(d.date))) {
      return bad(["days"], "Include every date of the period exactly once.");
    }
    v.days.forEach((d, i) => {
      if (d.date < v.periodStart || d.date > v.periodEnd) bad(["days", i, "date"], `${d.date} is outside the period.`);
      if (d.unavailable && d.windows.length) bad(["days", i, "windows"], `${d.date}: remove the windows or clear "Unavailable".`);
      const sorted = d.windows.map((w, j) => ({ ...w, j })).sort((a, b) => a.start.localeCompare(b.start));
      sorted.forEach((w, k) => {
        if (w.end <= w.start) bad(["days", i, "windows", w.j, "end"], `${d.date}: the end must be after the start.`);
        else if (k > 0 && sorted[k - 1] && w.start < sorted[k - 1]!.end) {
          bad(["days", i, "windows", w.j, "start"], `${d.date}: windows overlap.`);
        }
      });
    });
  });

export type AvailabilityInput = z.infer<typeof availabilitySchema>;

export type RpcWindow = { work_date: string; starts_at: string | null; ends_at: string | null; unavailable: boolean };

/** The jsonb the submit RPC takes. The work date is the start instant's date in the reporting zone. */
export function toRpcWindows(input: AvailabilityInput, reportingTz: SupportedTimeZone): RpcWindow[] {
  return input.days.flatMap((d): RpcWindow[] =>
    d.unavailable
      ? [{ work_date: d.date, starts_at: null, ends_at: null, unavailable: true }]
      : d.windows.map((w) => {
          const start = zonedTimeToUtc(d.date, w.start, input.entryTz);
          return {
            work_date: workDateFor(start, reportingTz),
            starts_at: start.toISOString(),
            ends_at: zonedTimeToUtc(d.date, w.end, input.entryTz).toISOString(),
            unavailable: false,
          };
        }),
  );
}

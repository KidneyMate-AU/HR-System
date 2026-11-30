import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import type { SupportedTimeZone } from "@/lib/time/zones";

/** The yyyy-MM-dd date of an instant in the reporting zone (the shift's work date). */
export function workDateFor(instant: Date, reportingTz: SupportedTimeZone): string {
  return format(new TZDate(instant.getTime(), reportingTz), "yyyy-MM-dd");
}

/** The UTC instant of a wall-clock date and time in a zone; TZDate resolves DST. */
export function zonedTimeToUtc(date: string, time: string, tz: SupportedTimeZone): Date {
  const [y = 0, mo = 1, d = 1] = date.split("-").map(Number);
  const [h = 0, mi = 0] = time.split(":").map(Number);
  return new Date(new TZDate(y, mo - 1, d, h, mi, 0, tz).getTime());
}

/** Total minutes covered by the windows, with overlaps counted once. */
export function windowMinutes(windows: { startsAt: Date; endsAt: Date }[]): number {
  const sorted = [...windows].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  let total = 0;
  let curEnd = -Infinity;
  for (const w of sorted) {
    const s = Math.max(w.startsAt.getTime(), curEnd);
    const e = w.endsAt.getTime();
    if (e > s) total += e - s;
    curEnd = Math.max(curEnd, e);
  }
  return Math.round(total / 60000);
}

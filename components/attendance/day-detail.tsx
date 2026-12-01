import type { DayDetailData } from "@/lib/attendance/admin-queries";
import { formatInZone, type SupportedTimeZone } from "@/lib/time/zones";

const hm = (m: number | null) => (m === null ? "none" : `${Math.floor(Math.abs(m) / 60)}h ${String(Math.abs(m) % 60).padStart(2, "0")}m`);
const at = (iso: string | null, tz: SupportedTimeZone) => (iso ? formatInZone(new Date(iso), tz, "HH:mm") : "still open");

export function DayDetail({ day, tz }: { day: DayDetailData; tz: SupportedTimeZone }) {
  const diff = day.netMin !== null && day.scheduledMin !== null ? day.netMin - day.scheduledMin : null;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
        {[["Scheduled", hm(day.scheduledMin)], ["Net worked", hm(day.netMin)], ["Breaks", hm(day.breakMin)],
          ["Difference", diff === null ? "none" : `${diff < 0 ? "-" : "+"}${hm(diff)}`]].map(([k, v]) => (
          <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
        ))}
      </dl>
      <p><span className="text-muted-foreground">Availability: </span>{day.windows.length ? day.windows.join(", ") : "none approved"}</p>
      <div>
        <p className="text-xs text-muted-foreground">Punches ({tz === "Asia/Dhaka" ? "Dhaka" : "Melbourne"} time)</p>
        {day.shifts.length === 0 ? <p>No punches</p> : (
          <ul className="flex flex-col gap-1">
            {day.shifts.map((s) => (
              <li key={s.id}>
                {at(s.clockOn, tz)} to {at(s.clockOff, tz)}
                {s.breaks.length > 0 ? <span className="text-muted-foreground"> (breaks: {s.breaks.map((b) => `${at(b.start, tz)} to ${at(b.end, tz)}`).join(", ")})</span> : null}
                {s.explanations.map((e) => <p key={e} className="ml-3 text-muted-foreground">{e}</p>)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {day.results.length > 0 ? (
        <ul className="flex flex-col gap-0.5" aria-label="Rule results">
          {day.results.map((r, i) => (
            <li key={i} className={r.passed || day.status === "approved" || day.status === "rejected" ? "text-muted-foreground" : "text-destructive"}>
              {r.passed ? "Passed" : "Failed"}: {r.detail}
            </li>
          ))}
        </ul>
      ) : null}
      {day.officialApprovedAt && day.status !== "approved" ? (
        <p className="text-muted-foreground">Official figures stay at the last approved version ({hm(day.officialNetMin)} net) until this day is approved.</p>
      ) : null}
      <div>
        <p className="text-xs text-muted-foreground">Corrections</p>
        {day.corrections.length === 0 ? <p className="text-muted-foreground">None</p> : (
          <ul className="flex flex-col gap-1">
            {day.corrections.map((c) => (
              <li key={c.id}>{c.what}: {c.before} changed to {c.after} by {c.actor} at {c.at}. Reason: {c.reason}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

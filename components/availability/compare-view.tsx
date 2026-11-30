import type { DayView } from "@/lib/availability/queries";

const fmt = (d?: DayView) =>
  !d ? "—" : d.unavailable || !d.windows.length ? "Unavailable" : d.windows.map((w) => `${w.start}–${w.end}`).join(", ");
const label = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Current effective vs proposed, one row per date of the period. */
export function CompareView({ start, end, current, proposed, zoneLabel }: {
  start: string; end: string; current: DayView[]; proposed: DayView[]; zoneLabel: string;
}) {
  const dates: string[] = [];
  for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 86400000) {
    dates.push(new Date(t).toISOString().slice(0, 10));
  }
  const cur = new Map(current.map((d) => [d.date, d]));
  const pro = new Map(proposed.map((d) => [d.date, d]));
  return (
    <table className="w-full text-sm">
      <caption className="pb-1 text-left text-xs text-muted-foreground">Times in {zoneLabel}</caption>
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th className="py-1 pr-3 font-medium">Date</th><th className="py-1 pr-3 font-medium">Current</th><th className="py-1 font-medium">Proposed</th>
        </tr>
      </thead>
      <tbody>
        {dates.map((date) => {
          const changed = fmt(cur.get(date)) !== fmt(pro.get(date)) && !(fmt(cur.get(date)) === "—" && fmt(pro.get(date)) === "—");
          return (
            <tr key={date} className="border-t">
              <td className="py-1 pr-3">{label(date)}</td>
              <td className="py-1 pr-3 text-muted-foreground">{fmt(cur.get(date))}</td>
              <td className={changed ? "py-1 font-medium" : "py-1"}>{fmt(pro.get(date)) === "—" ? "Unavailable (omitted)" : fmt(pro.get(date))}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

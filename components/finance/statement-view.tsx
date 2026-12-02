import { ADDITIONAL_POLICY_LABELS, FEE_METHOD_LABELS, formatMoney } from "@/lib/finance/fees";
import type { StatementWithWork } from "@/lib/finance/statement";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

// Minutes → hours for display only (not money).
export const hrs = (min: number | null) => (min === null ? "—" : (min / 60).toFixed(2));
const trim = (v: string) => v.replace(/(\.\d\d\d*?)0+$/, "$1");
const WARNINGS: Record<string, string> = {
  no_terms: "Some recorded days fall before any service fee terms exist.",
  target_missing: "A monthly target has not been agreed for this month, so no lines are priced.",
  additional_hours_need_approval: "Additional hours need approval and are not priced yet.",
};

/** ISO week label ("2026-W49") of a YYYY-MM-DD date. */
function isoWeek(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const year = d.getUTCFullYear();
  return `${year}-W${String(Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7)).padStart(2, "0")}`;
}

function Box({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="flex flex-col gap-2 rounded-xl border p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function StatementView({ data }: { data: StatementWithWork }) {
  const { statement: s, workUpdates, tasks } = data;
  const cur = s.currency ?? "";
  const money = (a: string) => (cur ? formatMoney(a, cur) : a);
  const weeks = new Map<string, { net: number; brk: number }>();
  for (const d of s.days) {
    const w = weeks.get(isoWeek(d.work_date)) ?? { net: 0, brk: 0 };
    w.net += d.net_min ?? 0;
    w.brk += d.break_min ?? 0;
    weeks.set(isoWeek(d.work_date), w);
  }
  const buckets: Array<[string, number]> = [
    ["Recorded", s.minutes.recorded],
    ["Approved", s.minutes.approved],
    ["Pending", s.minutes.pending],
    ["Disputed", s.minutes.disputed],
    ["Breaks", s.minutes.breaks],
  ];

  return (
    <div className="flex flex-col gap-4" data-testid="statement">
      <Box title={`Billing period ${s.period.start} to ${s.period.end}`}>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
          <div><dt className="text-muted-foreground">Contracted hours</dt><dd className="font-medium">{s.target_hours ? `${trim(s.target_hours)} h` : "Not set"}</dd></div>
          <div><dt className="text-muted-foreground">Approved hours</dt><dd className="font-medium" data-testid="approved-hours">{hrs(s.minutes.approved)} h</dd></div>
          <div><dt className="text-muted-foreground">Estimated fee</dt><dd className="font-medium" data-testid="estimated-total">{money(s.total)}</dd></div>
        </dl>
        {s.terms.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="no-fee-terms">
            No service fee is set up for this period yet, so no amount can be calculated. Your administrator sets it under People → Service fees.
          </p>
        ) : null}
        {s.terms.map((t) => (
          <p key={t.id} className="text-sm text-muted-foreground">
            From {t.effective_from}: {FEE_METHOD_LABELS[t.method as keyof typeof FEE_METHOD_LABELS] ?? t.method}
            {t.monthly_fee ? `, fee ${formatMoney(t.monthly_fee, t.currency)}` : ""}
            {t.hourly_rate ? `, rate ${formatMoney(trim(t.hourly_rate), t.currency)}/h` : ""}
            {t.monthly_target_hours ? `, target ${trim(t.monthly_target_hours)} h` : ""}. Additional hours:{" "}
            {ADDITIONAL_POLICY_LABELS[t.additional_hours_policy as keyof typeof ADDITIONAL_POLICY_LABELS] ?? t.additional_hours_policy}
            {t.additional_rate ? ` at ${formatMoney(trim(t.additional_rate), t.currency)}/h` : ""}.
          </p>
        ))}
        {s.warnings.map((w) => (
          <p key={w} role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">{WARNINGS[w] ?? w}</p>
        ))}
      </Box>

      <Box title="Hours">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-5">
          {buckets.map(([k, v]) => (
            <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{hrs(v)} h</dd></div>
          ))}
        </dl>
      </Box>

      <Box title="Days">
        {s.days.length === 0 ? <p className="text-sm text-muted-foreground">No recorded days in this period.</p> : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Net h</TableHead><TableHead className="text-right">Break h</TableHead></TableRow></TableHeader>
              <TableBody>
                {s.days.map((d) => (
                  <TableRow key={d.work_date}>
                    <TableCell>{d.work_date}</TableCell>
                    <TableCell>{d.status.replaceAll("_", " ")}</TableCell>
                    <TableCell className="text-right">{hrs(d.net_min)}</TableCell>
                    <TableCell className="text-right">{hrs(d.break_min)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {weeks.size > 0 ? (
          <p className="text-sm text-muted-foreground">
            Weekly subtotals (net):{" "}
            {[...weeks].map(([w, v]) => `${w} ${hrs(v.net)} h`).join(" · ")}
          </p>
        ) : null}
      </Box>

      <Box title="Exceptions">
        {s.exceptions.length === 0 ? <p className="text-sm text-muted-foreground">None. Every recorded day is approved.</p> : (
          <ul className="text-sm">
            {s.exceptions.map((e) => <li key={e.work_date}>{e.work_date}: {e.status.replaceAll("_", " ")}</li>)}
          </ul>
        )}
      </Box>

      <Box title="Lines">
        {s.lines.length === 0 ? <p className="text-sm text-muted-foreground">No priced lines yet.</p> : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Description</TableHead><TableHead className="text-right">Hours</TableHead><TableHead className="text-right">Rate</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
              <TableBody>
                {s.lines.map((l, i) => (
                  <TableRow key={i}>
                    <TableCell>{l.description}</TableCell>
                    <TableCell className="text-right">{l.hours ? trim(l.hours) : "—"}</TableCell>
                    <TableCell className="text-right">{l.rate ? money(trim(l.rate)) : "—"}</TableCell>
                    <TableCell className="text-right">{money(l.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-5">
          {([["Estimated", money(s.total)], ["Invoiced", "—"], ["Approved", "—"], ["Paid", "—"], ["Outstanding", "—"]] as const).map(([k, v]) => (
            <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
          ))}
        </dl>
      </Box>

      <Box title="Completed tasks">
        {tasks.length === 0 ? <p className="text-sm text-muted-foreground">None this month.</p> : (
          <ul className="text-sm">{tasks.map((t) => <li key={t.id}>{t.title} <span className="text-muted-foreground">({t.completedOn.slice(0, 10)})</span></li>)}</ul>
        )}
      </Box>

      <Box title="Work updates">
        {workUpdates.length === 0 ? <p className="text-sm text-muted-foreground">None this month.</p> : (
          <ul className="text-sm">{workUpdates.map((w) => <li key={w.id}>{w.workDate}: {w.title} <span className="text-muted-foreground">({w.status.replaceAll("_", " ")})</span></li>)}</ul>
        )}
      </Box>
    </div>
  );
}

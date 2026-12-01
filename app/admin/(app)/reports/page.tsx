import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/guards";
import { formatMoney } from "@/lib/finance/fees";
import { isIsoDate, PRESET_LABELS, REPORTS, resolvePeriod, type Preset, type ReportKey } from "@/lib/finance/reports";
import { getReportingTz } from "@/lib/settings/reporting-tz";
import { createServerSupabase } from "@/lib/supabase/server";
import { workDateFor } from "@/lib/time/work-date";

export const metadata: Metadata = { title: "Reports" };
type Params = { preset?: string; ref?: string; from?: string; to?: string };
const MAX_ROWS = 200;
const field = "rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const p = await searchParams;
  const today = workDateFor(new Date(), await getReportingTz());
  const preset: Preset = p.preset && p.preset in PRESET_LABELS ? (p.preset as Preset) : "month";
  const ref = isIsoDate(p.ref) ? p.ref : today;
  let period: { from: string; to: string } | null = null;
  let problem: string | null = null;
  try {
    period = resolvePeriod(preset, ref, { from: p.from, to: p.to });
  } catch (e) {
    problem = (e as Error).message;
  }

  return (
    <div className="flex max-w-6xl flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Reports</h1>
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border p-4">
        <label className="grid gap-1 text-sm">Period
          <select name="preset" defaultValue={preset} className={field}>
            {(Object.keys(PRESET_LABELS) as Preset[]).map((k) => <option key={k} value={k}>{PRESET_LABELS[k]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">Date in the period<input type="date" name="ref" defaultValue={ref} className={field} /></label>
        <label className="grid gap-1 text-sm">From (custom)<input type="date" name="from" defaultValue={p.from} className={field} /></label>
        <label className="grid gap-1 text-sm">To (custom)<input type="date" name="to" defaultValue={p.to} className={field} /></label>
        <button type="submit" className="h-8 rounded-lg bg-primary px-3 text-sm text-primary-foreground">Run</button>
      </form>
      {problem || !period ? <p role="alert" className="text-sm text-destructive">{problem}</p> : <Results from={period.from} to={period.to} />}
    </div>
  );
}

async function Results({ from, to }: { from: string; to: string }) {
  const db = await createServerSupabase();
  const [totals, ...tables] = await Promise.all([
    db.rpc("report_totals", { p_from: from, p_to: to }),
    ...(Object.keys(REPORTS) as ReportKey[]).map((k) => db.rpc(REPORTS[k].rpc, { p_from: from, p_to: to })),
  ]);
  if (totals.error) throw new Error(`Could not run the reports: ${totals.error.message}`);
  const keys = Object.keys(REPORTS) as ReportKey[];
  return (
    <>
      <p className="text-sm text-muted-foreground">{from} to {to}. Amounts are never added across currencies. Outstanding is as of {to}.</p>
      {totals.data.length === 0 ? <p className="text-sm text-muted-foreground">Nothing in this period.</p> : (
        <div className="grid gap-3 sm:grid-cols-2" data-testid="report-totals">
          {totals.data.map((t) => (
            <section key={t.currency} className="flex flex-col gap-2 rounded-xl border p-4" data-testid={`totals-${t.currency}`}>
              <h2 className="text-sm font-semibold">{t.currency}</h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Invoiced</dt><dd className="text-right">{formatMoney(t.invoiced, t.currency)}</dd>
                <dt className="text-muted-foreground">Paid</dt><dd className="text-right">{formatMoney(t.paid, t.currency)}</dd>
                <dt className="text-muted-foreground">Outstanding</dt><dd className="text-right">{formatMoney(t.outstanding, t.currency)}</dd>
                <dt className="text-muted-foreground">AUD debited</dt><dd className="text-right">{formatMoney(t.aud_debited, "AUD")}</dd>
              </dl>
            </section>
          ))}
        </div>
      )}
      {keys.map((k, i) => {
        const res = tables[i]!;
        const rows = (res.data ?? []) as unknown as Array<Record<string, string | null>>;
        return (
          <section key={k} className="flex flex-col gap-2 rounded-xl border p-4" data-testid={`report-${k}`}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">{REPORTS[k].title} ({rows.length})</h2>
              <a className="text-sm underline" href={`/api/reports/${k}?from=${from}&to=${to}`}>Download CSV</a>
            </div>
            {res.error ? <p role="alert" className="text-sm text-destructive">Couldn&apos;t load this report.</p> : rows.length === 0 ? <p className="text-sm text-muted-foreground">No rows.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead><tr className="border-b">{REPORTS[k].columns.map((c) => <th key={c} className="whitespace-nowrap py-1 pr-3 font-medium">{c.replaceAll("_", " ")}</th>)}</tr></thead>
                  <tbody>
                    {rows.slice(0, MAX_ROWS).map((r, n) => (
                      <tr key={n} className="border-b">{REPORTS[k].columns.map((c) => <td key={c} className="whitespace-nowrap py-1 pr-3">{r[c] ?? ""}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > MAX_ROWS ? <p className="pt-1 text-xs text-muted-foreground">Showing the first {MAX_ROWS}; the CSV has every row.</p> : null}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

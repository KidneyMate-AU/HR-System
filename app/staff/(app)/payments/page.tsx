import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PeriodPicker } from "@/components/finance/period-picker";
import { StatementView, hrs } from "@/components/finance/statement-view";
import { requireEmployee } from "@/lib/auth/guards";
import { formatMoney } from "@/lib/finance/fees";
import { INVOICE_STATUS_LABELS } from "@/lib/finance/invoices";
import { MONTH_RE, getStatement, monthBounds, recentMonths } from "@/lib/finance/statement";
import { getReportingTz } from "@/lib/settings/reporting-tz";
import { createServerSupabase } from "@/lib/supabase/server";
import { workDateFor } from "@/lib/time/work-date";

export const metadata: Metadata = { title: "Payments" };

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireEmployee();
  const db = await createServerSupabase();
  const { data } = await db.from("employees").select("engagement_type").eq("id", user.id).maybeSingle();
  if (data?.engagement_type !== "contractor") notFound();

  const [{ month: asked }, tz, { data: org }] = await Promise.all([
    searchParams,
    getReportingTz(),
    db.from("org_settings").select("invoice_request_opens_days_before").maybeSingle(),
  ]);
  const current = workDateFor(new Date(), tz).slice(0, 7);
  const month = asked && MONTH_RE.test(asked) && asked <= current ? asked : current;
  const months = [...new Set([...recentMonths(current), month])];

  const { start, end } = monthBounds(month);
  const [data2, { data: invoices }] = await Promise.all([
    getStatement(user.id, month),
    db
      .from("invoices")
      .select("id, number, kind, status, currency, total::text, due_date, document_version_id, statement_document_version_id, invoice_events(id, to_status, note, line_id, created_at)")
      .eq("employee_id", user.id)
      .eq("period_start", start)
      .neq("status", "draft")
      .order("submitted_at"),
  ]);
  const opens = new Date(`${end}T00:00:00Z`);
  opens.setUTCDate(opens.getUTCDate() - (org?.invoice_request_opens_days_before ?? 0));
  const isOpen = opens.toISOString().slice(0, 10) <= workDateFor(new Date(), tz);
  const live = (invoices ?? []).filter((i) => i.status !== "cancelled");
  const standard = live.find((i) => i.kind === "standard");
  const request =
    !standard || standard.status === "changes_requested"
      ? { kind: "standard", label: standard ? "Resubmit invoice" : "Request payment" }
      : live.some((i) => i.kind === "supplementary" && i.status !== "changes_requested")
        ? null
        : { kind: "supplementary", label: "Request supplementary payment" };
  const s = data2.statement;
  const money = (a: string, c: string) => formatMoney(a, c);

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Payments</h1>
        <div className="flex items-center gap-3">
          <Link href="/payments/history" className="text-sm underline">History</Link>
          <PeriodPicker months={months} value={month} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
        <p className="text-sm">
          Approved so far: <strong>{hrs(s.minutes.approved)} h</strong>. Estimated fee:{" "}
          <strong>{s.currency ? formatMoney(s.total, s.currency) : s.total}</strong>
        </p>
        {!request ? null : isOpen ? (
          <Link
            href={`/payments/request?month=${month}${request.kind === "supplementary" ? "&kind=supplementary" : ""}`}
            className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-sm text-primary-foreground"
          >
            {request.label}
          </Link>
        ) : (
          <button type="button" disabled className="h-8 rounded-lg border px-3 text-sm opacity-50">
            Request payment (opens {opens.toISOString().slice(0, 10)})
          </button>
        )}
      </div>
      {invoices?.length ? (
        <section className="flex flex-col gap-2 rounded-xl border p-4" data-testid="my-invoices">
          <h2 className="text-sm font-semibold">Invoices</h2>
          <ul className="flex flex-col gap-3 text-sm">
            {invoices.map((i) => (
              <li key={i.id} className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <strong>{i.number}</strong>
                  {i.kind === "supplementary" ? <span>Supplementary</span> : null}
                  <span>{INVOICE_STATUS_LABELS[i.status]}</span>
                  <span>{money(i.total as unknown as string, i.currency)}</span>
                  <span className="text-muted-foreground">Due {i.due_date}</span>
                  {i.document_version_id ? <a className="underline" href={`/api/documents/${i.document_version_id}`}>Invoice PDF</a> : <span className="text-muted-foreground">PDF pending</span>}
                  {i.statement_document_version_id ? <a className="underline" href={`/api/documents/${i.statement_document_version_id}`}>Statement PDF</a> : null}
                </div>
                {i.invoice_events
                  .filter((e) => e.note && (e.to_status === "changes_requested" || e.line_id))
                  .map((e) => (
                    <p key={e.id} className="rounded-lg bg-muted px-3 py-2">
                      {e.line_id ? "Disputed line" : "Changes requested"}: {e.note}
                    </p>
                  ))}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <StatementView data={data2} />
    </div>
  );
}

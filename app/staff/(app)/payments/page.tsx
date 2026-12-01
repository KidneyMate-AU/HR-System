import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PeriodPicker } from "@/components/finance/period-picker";
import { StatementView, hrs } from "@/components/finance/statement-view";
import { requireEmployee } from "@/lib/auth/guards";
import { formatMoney } from "@/lib/finance/fees";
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

  const data2 = await getStatement(user.id, month);
  const { end } = monthBounds(month);
  const opens = new Date(`${end}T00:00:00Z`);
  opens.setUTCDate(opens.getUTCDate() - (org?.invoice_request_opens_days_before ?? 0));
  const s = data2.statement;

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Payments</h1>
        <PeriodPicker months={months} value={month} />
      </div>
      {month === current ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
          <p className="text-sm">
            Approved so far: <strong>{hrs(s.minutes.approved)} h</strong>. Estimated fee:{" "}
            <strong>{s.currency ? formatMoney(s.total, s.currency) : s.total}</strong>
          </p>
          <button type="button" disabled className="h-8 rounded-lg border px-3 text-sm opacity-50">
            Request payment (opens {opens.toISOString().slice(0, 10)})
          </button>
        </div>
      ) : null}
      <StatementView data={data2} />
    </div>
  );
}

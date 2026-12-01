import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RequestPaymentForm } from "@/components/finance/request-payment-form";
import { StatementView } from "@/components/finance/statement-view";
import { requireEmployee } from "@/lib/auth/guards";
import { UNAPPROVED_NOTE } from "@/lib/finance/invoices";
import { MONTH_RE, getStatement } from "@/lib/finance/statement";
import { getReportingTz } from "@/lib/settings/reporting-tz";
import { createServerSupabase } from "@/lib/supabase/server";
import { workDateFor } from "@/lib/time/work-date";

export const metadata: Metadata = { title: "Request payment" };

export default async function RequestPaymentPage({ searchParams }: { searchParams: Promise<{ month?: string; kind?: string }> }) {
  const user = await requireEmployee();
  const db = await createServerSupabase();
  const { data } = await db.from("employees").select("engagement_type").eq("id", user.id).maybeSingle();
  if (data?.engagement_type !== "contractor") notFound();

  const [{ month, kind: askedKind }, tz] = await Promise.all([searchParams, getReportingTz()]);
  const today = workDateFor(new Date(), tz);
  if (!month || !MONTH_RE.test(month) || month > today.slice(0, 7)) notFound();
  const kind = askedKind === "supplementary" ? "supplementary" : "standard";
  const st = await getStatement(user.id, month);

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">
          Request payment: {month}
          {kind === "supplementary" ? " (supplementary)" : ""}
        </h1>
        <Link href={`/payments?month=${month}`} className="text-sm underline">
          Back to Payments
        </Link>
      </div>
      <p className="rounded-lg bg-muted px-3 py-2 text-sm">{UNAPPROVED_NOTE}</p>
      <StatementView data={st} />
      <RequestPaymentForm
        employeeId={user.id}
        month={month}
        kind={kind}
        reimbursementsAllowed={st.statement.terms.length > 0 && st.statement.terms.every((t) => t.reimbursements_allowed)}
      />
    </div>
  );
}

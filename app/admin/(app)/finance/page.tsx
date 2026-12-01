import type { Metadata } from "next";
import Link from "next/link";
import { PaymentHistory } from "@/components/finance/payment-history";
import { InvoiceRegister, type RegisterRow } from "@/components/finance/invoice-register";
import { requireAdmin } from "@/lib/auth/guards";
import { formatMoney } from "@/lib/finance/fees";
import { INVOICE_STATUS_LABELS, type InvoiceStatus } from "@/lib/finance/invoices";
import { HISTORY_SELECT, toHistory } from "@/lib/finance/payments";
import { MONTH_RE } from "@/lib/finance/statement";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Finance" };

const TABS = { overview: "Overview", invoices: "Invoices", payments: "Payments", outstanding: "Outstanding" } as const;
type Tab = keyof typeof TABS;
type Params = { tab?: string; q?: string; status?: string; month?: string };

export default async function FinancePage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const p = await searchParams;
  const tab: Tab = p.tab && p.tab in TABS ? (p.tab as Tab) : "overview";
  const db = await createServerSupabase();

  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Finance</h1>
      <nav className="flex flex-wrap gap-1 border-b" aria-label="Finance sections">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link
            key={t}
            href={`/finance?tab=${t}`}
            aria-current={t === tab ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${t === tab ? "border-primary font-medium" : "border-transparent text-muted-foreground"}`}
          >
            {TABS[t]}
          </Link>
        ))}
      </nav>
      {tab === "overview" ? <Overview db={db} /> : null}
      {tab === "invoices" ? <Invoices db={db} p={p} /> : null}
      {tab === "outstanding" ? <Outstanding db={db} /> : null}
      {tab === "payments" ? <Payments db={db} /> : null}
    </div>
  );
}

type Db = Awaited<ReturnType<typeof createServerSupabase>>;

async function Overview({ db }: { db: Db }) {
  const { data, error } = await db.rpc("finance_overview");
  if (error) throw new Error(`Could not load the overview: ${error.message}`);
  if (!data.length) return <p className="text-sm text-muted-foreground">No submitted invoices yet.</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {data.map((c) => (
        <section key={c.currency} className="flex flex-col gap-2 rounded-xl border p-4" data-testid={`overview-${c.currency}`}>
          <h2 className="text-sm font-semibold">{c.currency}</h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Pending review ({c.pending_count})</dt>
            <dd className="text-right">{formatMoney(c.pending_total, c.currency)}</dd>
            <dt className="text-muted-foreground">Approved ({c.approved_count})</dt>
            <dd className="text-right">{formatMoney(c.approved_total, c.currency)}</dd>
            <dt className="text-muted-foreground">Overdue ({c.overdue_count})</dt>
            <dd className="text-right">{formatMoney(c.overdue_total, c.currency)}</dd>
            <dt className="text-muted-foreground">Outstanding</dt>
            <dd className="text-right">{formatMoney(c.outstanding_total, c.currency)}</dd>
            <dt className="text-muted-foreground">Paid this month</dt>
            <dd className="text-right">{formatMoney(c.paid_this_month, c.currency)}</dd>
          </dl>
        </section>
      ))}
    </div>
  );
}

const SELECT =
  "id, number, status, period_start, currency, total::text, outstanding, due_date, employees!inner(employee_code, app_users!inner(full_name))";

type Raw = {
  id: string;
  number: string | null;
  status: InvoiceStatus;
  period_start: string;
  currency: string;
  total: unknown;
  outstanding: string | null;
  due_date: string | null;
  employees: { employee_code: string; app_users: { full_name: string } };
};
const toRow = (r: Raw): RegisterRow => ({
  id: r.id,
  number: r.number ?? "—",
  contractor: `${r.employees.app_users.full_name} (${r.employees.employee_code})`,
  period: r.period_start.slice(0, 7),
  status: r.status,
  currency: r.currency,
  total: r.total as string,
  outstanding: r.outstanding ?? undefined,
  dueDate: r.due_date,
});

async function Invoices({ db, p }: { db: Db; p: Params }) {
  const status = p.status && p.status in INVOICE_STATUS_LABELS && p.status !== "draft" ? (p.status as InvoiceStatus) : "";
  const month = p.month && MONTH_RE.test(p.month) ? p.month : "";
  const q = (p.q ?? "").trim().slice(0, 100);
  let query = db.from("invoices").select(SELECT).order("submitted_at", { ascending: false }).limit(500);
  if (status) query = query.eq("status", status);
  if (month) query = query.eq("period_start", `${month}-01`);
  const { data, error } = await query;
  if (error) throw new Error(`Could not load invoices: ${error.message}`);
  // shortcut: search across number and contractor name filters the newest 500 in memory; move to SQL if the register outgrows it.
  const needle = q.toLowerCase();
  const rows = (data as unknown as Raw[]).map(toRow).filter((r) => !needle || `${r.number} ${r.contractor}`.toLowerCase().includes(needle));
  return <InvoiceRegister rows={rows} tab="invoices" filters={{ q, status, month }} />;
}

async function Outstanding({ db }: { db: Db }) {
  const { data, error } = await db
    .from("invoices")
    .select(SELECT)
    .in("status", ["approved_for_payment", "partially_paid"])
    .order("due_date");
  if (error) throw new Error(`Could not load invoices: ${error.message}`);
  return <InvoiceRegister rows={(data as unknown as Raw[]).map(toRow)} tab="outstanding" showOutstanding />;
}

async function Payments({ db }: { db: Db }) {
  const { data, error } = await db
    .from("invoices")
    .select(HISTORY_SELECT.replace("payments(", "payments!inner("))
    .order("submitted_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(`Could not load payments: ${error.message}`);
  const rows = toHistory(data);
  if (!rows.length) return <p className="text-sm text-muted-foreground">No payments recorded yet.</p>;
  return <PaymentHistory invoices={rows} mode="admin" />;
}

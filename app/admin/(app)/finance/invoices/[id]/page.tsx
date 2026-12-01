import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PaymentHistory } from "@/components/finance/payment-history";
import { RecordPaymentDialog } from "@/components/finance/record-payment-dialog";
import { InvoiceActions } from "@/components/finance/invoice-actions";
import { InvoicePreview } from "@/components/finance/invoice-preview";
import { StatementView } from "@/components/finance/statement-view";
import { requireAdmin } from "@/lib/auth/guards";
import { formatMoney } from "@/lib/finance/fees";
import { INVOICE_STATUS_LABELS } from "@/lib/finance/invoices";
import { HISTORY_SELECT, toHistory } from "@/lib/finance/payments";
import { getReportingTz } from "@/lib/settings/reporting-tz";
import { workDateFor } from "@/lib/time/work-date";
import { getPeriodWork, type Statement } from "@/lib/finance/statement";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Invoice" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-xl border p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const db = await createServerSupabase();
  const { data: inv, error } = await db
    .from("invoices")
    .select(
      `id, employee_id, number, kind, source, status, period_start, period_end, currency, total::text, amount_due, outstanding, due_date, submitted_at,
       external_number, statement_snapshot, document_version_id, statement_document_version_id, supersedes_id,
       employees!inner(employee_code, app_users!inner(full_name)),
       offer_letter_versions!inner(version_no, checksum, offer_letters!offer_letter_versions_offer_id_fkey(title, agreement_type)),
       invoice_lines(id, position, kind, description, hours::text, rate::text, amount::text),
       invoice_adjustments(id, amount::text, reason, created_at, app_users(full_name)),
       invoice_events(id, from_status, to_status, note, line_id, created_at, app_users(full_name))`,
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the invoice: ${error.message}`);
  if (!inv) notFound();

  const month = inv.period_start.slice(0, 7);
  const { data: hist } = await db.from("invoices").select(HISTORY_SELECT).eq("id", id).single();
  const payable = inv.status === "approved_for_payment" || inv.status === "partially_paid";
  const today = workDateFor(new Date(), await getReportingTz());
  const work = await getPeriodWork(inv.employee_id, month);
  const lines = [...inv.invoice_lines].sort((a, b) => a.position - b.position).map((l) => ({ ...l, hours: l.hours as string | null, rate: l.rate as string | null, amount: l.amount as unknown as string }));
  const lineName = new Map(lines.map((l) => [l.id, l.description]));
  const events = [...inv.invoice_events].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const agreement = inv.offer_letter_versions;
  const total = inv.total as unknown as string;
  const pdfPending = !inv.statement_document_version_id || (inv.source === "generated" && !inv.document_version_id);

  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">
          {inv.kind === "supplementary" ? "Supplementary invoice" : "Invoice"} {inv.number}
        </h1>
        <Link href="/finance?tab=invoices" className="text-sm underline">
          Back to invoices
        </Link>
      </div>

      <Box title="Summary">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
          <div><dt className="text-muted-foreground">Contractor</dt><dd><Link className="underline" href={`/employees/${inv.employee_id}?tab=finance&month=${month}`}>{inv.employees.app_users.full_name} ({inv.employees.employee_code})</Link></dd></div>
          <div><dt className="text-muted-foreground">Period</dt><dd>{inv.period_start} to {inv.period_end}</dd></div>
          <div><dt className="text-muted-foreground">Status</dt><dd data-testid="invoice-status">{INVOICE_STATUS_LABELS[inv.status]}</dd></div>
          <div><dt className="text-muted-foreground">Due</dt><dd>{inv.due_date}</dd></div>
          <div><dt className="text-muted-foreground">Total</dt><dd>{formatMoney(total, inv.currency)}</dd></div>
          <div><dt className="text-muted-foreground">Amount due</dt><dd>{inv.amount_due ? formatMoney(inv.amount_due, inv.currency) : "—"}</dd></div>
          <div><dt className="text-muted-foreground">Submitted</dt><dd>{inv.submitted_at?.slice(0, 10)}</dd></div>
          {inv.external_number ? <div><dt className="text-muted-foreground">Contractor&apos;s number</dt><dd>{inv.external_number}</dd></div> : null}
        </dl>
        <p className="text-sm">
          Agreement:{" "}
          <Link className="underline" href={`/employees/${inv.employee_id}?tab=offers`}>
            {agreement.offer_letters.title ?? agreement.offer_letters.agreement_type.replaceAll("_", " ")} version {agreement.version_no}
          </Link>
          {agreement.checksum ? <span className="text-muted-foreground"> (checksum {agreement.checksum.slice(0, 12)})</span> : null}
        </p>
        {inv.supersedes_id ? (
          <p className="text-sm">
            Replaces <Link className="underline" href={`/finance/invoices/${inv.supersedes_id}`}>an earlier invoice</Link>.
          </p>
        ) : null}
        <p className="flex flex-wrap gap-3 text-sm">
          {inv.document_version_id ? <a className="underline" href={`/api/documents/${inv.document_version_id}`}>{inv.source === "external" ? "Contractor's invoice PDF" : "Service Invoice PDF"}</a> : <span>Invoice PDF pending</span>}
          {inv.statement_document_version_id ? <a className="underline" href={`/api/documents/${inv.statement_document_version_id}`}>Statement PDF</a> : <span>Statement PDF pending</span>}
          <Link className="underline" href={`/employees/${inv.employee_id}?tab=finance&month=${month}`}>Attendance this month</Link>
          <Link className="underline" href={`/work-updates?person=${inv.employee_id}&from=${inv.period_start}&to=${inv.period_end}`}>Work updates this month</Link>
        </p>
      </Box>

      <Box title="Actions">
        <InvoiceActions invoiceId={inv.id} status={inv.status} lines={lines.map((l) => ({ id: l.id, description: l.description }))} pdfPending={pdfPending} />
      </Box>

      <Box title="Lines">
        <InvoicePreview currency={inv.currency} total={total} lines={lines} amountDue={inv.amount_due ?? undefined} />
      </Box>

      <Box title="Adjustments">
        {inv.invoice_adjustments.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : (
          <ul className="text-sm">
            {inv.invoice_adjustments.map((a) => (
              <li key={a.id}>
                {formatMoney(a.amount as unknown as string, inv.currency)}: {a.reason}{" "}
                <span className="text-muted-foreground">({a.app_users?.full_name}, {a.created_at.slice(0, 10)})</span>
              </li>
            ))}
          </ul>
        )}
      </Box>

      <Box title="Payments">
        {payable ? <div><RecordPaymentDialog invoiceId={inv.id} employeeId={inv.employee_id} currency={inv.currency} outstanding={inv.outstanding ?? "0.00"} today={today} /></div> : null}
        {hist ? <PaymentHistory invoices={toHistory([hist])} mode="admin" /> : null}
      </Box>

      <Box title="History">
        <ul className="text-sm" data-testid="invoice-events">
          {events.map((e) => (
            <li key={e.id}>
              {e.created_at.slice(0, 16).replace("T", " ")}: {e.from_status === e.to_status ? (e.line_id ? "Line disputed" : "Note") : `${e.from_status ? INVOICE_STATUS_LABELS[e.from_status] : "—"} → ${INVOICE_STATUS_LABELS[e.to_status]}`}
              {e.line_id ? ` (${lineName.get(e.line_id) ?? "line"})` : ""}
              {e.note ? `: ${e.note}` : ""} <span className="text-muted-foreground">{e.app_users?.full_name}</span>
            </li>
          ))}
        </ul>
      </Box>

      <h2 className="text-base font-semibold">Statement as submitted</h2>
      <StatementView data={{ statement: inv.statement_snapshot as unknown as Statement, ...work }} />
    </div>
  );
}

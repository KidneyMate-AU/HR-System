"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/finance/fees";
import { INVOICE_STATUS_LABELS } from "@/lib/finance/invoices";
import { acknowledgePayment, verifyPayment } from "@/lib/finance/payment-actions";
import { METHOD_LABELS, verificationLabel, type HistoryInvoice } from "@/lib/finance/payments";

/** Invoices and their payments with PDFs. Staff can confirm receipt or report a discrepancy; admins verify. */
export function PaymentHistory({ invoices, mode }: { invoices: HistoryInvoice[]; mode: "admin" | "staff" }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [disputing, setDisputing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function run(id: string, fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) {
    setBusy(id);
    setError(null);
    const res = await fn();
    setBusy(null);
    if (!res.ok) return setError(res.error);
    toast.success(done);
    setDisputing(null);
    setNote("");
    router.refresh();
  }

  if (!invoices.length) return <p className="text-sm text-muted-foreground">No invoices yet.</p>;
  return (
    <ul className="flex flex-col gap-4 text-sm" data-testid="payment-history">
      {invoices.map((i) => (
        <li key={i.id} className="flex flex-col gap-2 rounded-xl border p-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong>{i.number}</strong>
            <span>{i.period_start.slice(0, 7)}</span>
            <span>{INVOICE_STATUS_LABELS[i.status]}</span>
            <span>{formatMoney(i.total, i.currency)}</span>
            {i.outstanding ? <span className="text-muted-foreground">Outstanding {formatMoney(i.outstanding, i.currency)}</span> : null}
            {i.document_version_id ? <a className="underline" href={`/api/documents/${i.document_version_id}`}>Invoice PDF</a> : null}
            {i.statement_document_version_id ? <a className="underline" href={`/api/documents/${i.statement_document_version_id}`}>Statement PDF</a> : null}
          </div>
          {i.payments.map((p) => (
            <div key={p.id} className="flex flex-col gap-1 border-t pt-2" data-testid={`payment-${p.confirmation_no}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <strong>{p.confirmation_no}</strong>
                <span>{p.paid_on}</span>
                <span>{formatMoney(p.amount_sent, p.currency)}</span>
                <span>{METHOD_LABELS[p.method]}</span>
                {p.transaction_ref ? <span className="text-muted-foreground">Ref {p.transaction_ref}</span> : null}
                <span className="rounded bg-muted px-2 py-0.5" data-testid="verification">{verificationLabel(p.verification, mode === "admin" ? "admin" : "contractor")}</span>
                {p.has_receipt ? <span className="text-muted-foreground">Transfer evidence on file</span> : null}
                {p.confirmation_document_version_id ? <a className="underline" href={`/api/documents/${p.confirmation_document_version_id}`}>Confirmation PDF</a> : <span className="text-muted-foreground">Confirmation pending</span>}
              </div>
              {p.discrepancy_note ? <p className="rounded-lg bg-muted px-3 py-2">Discrepancy: {p.discrepancy_note}</p> : null}
              {mode === "admin" && p.verification === "recorded" ? (
                <div><Button size="sm" variant="outline" disabled={busy === p.id} onClick={() => run(p.id, () => verifyPayment(p.id), "Payment verified")}>Mark verified</Button></div>
              ) : null}
              {mode === "staff" && (p.verification === "recorded" || p.verification === "verified") ? (
                disputing === p.id ? (
                  <div className="flex flex-col gap-2">
                    <label htmlFor={`d-${p.id}`}>What doesn&apos;t match?</label>
                    <textarea id={`d-${p.id}`} className="rounded-lg border border-input bg-transparent px-2.5 py-1.5" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
                    <div className="flex gap-2">
                      <Button size="sm" disabled={busy === p.id} onClick={() => run(p.id, () => acknowledgePayment({ id: p.id, ok: false, note }), "Discrepancy reported")}>Send report</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDisputing(null)}>Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Button size="sm" disabled={busy === p.id} onClick={() => run(p.id, () => acknowledgePayment({ id: p.id, ok: true }), "Receipt confirmed")}>I received this payment</Button>
                    <Button size="sm" variant="outline" onClick={() => { setDisputing(p.id); setError(null); }}>Report a discrepancy</Button>
                  </div>
                )
              ) : null}
            </div>
          ))}
        </li>
      ))}
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
    </ul>
  );
}

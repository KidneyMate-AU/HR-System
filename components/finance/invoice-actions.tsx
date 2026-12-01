"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { recordAdjustment, regenerateInvoicePdfs, reviewInvoice } from "@/lib/finance/invoice-actions";
import type { InvoiceReviewAction, InvoiceStatus } from "@/lib/finance/invoices";

type Form = null | "request_changes" | "dispute_line" | "cancel" | "adjust";
const field = "w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm";

/** Admin review buttons. Notes are required where the database requires them; it re-checks every transition. */
export function InvoiceActions({
  invoiceId,
  status,
  lines,
  pdfPending,
}: {
  invoiceId: string;
  status: InvoiceStatus;
  lines: Array<{ id: string; description: string }>;
  pdfPending: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState<Form>(null);
  const [note, setNote] = useState("");
  const [line, setLine] = useState(lines[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reviewing = status === "submitted" || status === "under_review";

  async function run(fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) {
    setBusy(true);
    setError(null);
    const res = await fn();
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success(done);
    setForm(null);
    setNote("");
    setAmount("");
    router.refresh();
  }
  const review = (action: InvoiceReviewAction, done: string) =>
    run(() => reviewInvoice({ invoiceId, action, note: note || undefined, lineId: action === "dispute_line" ? line : undefined }), done);
  const open = (f: Form) => {
    setForm(f);
    setError(null);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {status === "submitted" ? (
          <Button variant="outline" disabled={busy} onClick={() => review("start_review", "Review started")}>
            Start review
          </Button>
        ) : null}
        {reviewing ? (
          <>
            <Button disabled={busy} onClick={() => review("approve", "Approved for payment")}>
              Approve for payment
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => open("request_changes")}>
              Request changes
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => open("dispute_line")}>
              Dispute a line
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => open("cancel")}>
              Cancel invoice
            </Button>
          </>
        ) : null}
        {status === "under_review" || status === "approved_for_payment" ? (
          <Button variant="outline" disabled={busy} onClick={() => open("adjust")}>
            Record adjustment
          </Button>
        ) : null}
        {pdfPending ? (
          <Button variant="outline" disabled={busy} onClick={() => run(() => regenerateInvoicePdfs(invoiceId), "PDFs created")}>
            Regenerate
          </Button>
        ) : null}
      </div>

      {form ? (
        <form
          className="flex max-w-xl flex-col gap-2 rounded-xl border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (form === "adjust") void run(() => recordAdjustment({ invoiceId, amount, reason: note }), "Adjustment recorded");
            else void review(form, form === "cancel" ? "Invoice cancelled" : form === "dispute_line" ? "Line disputed" : "Changes requested");
          }}
        >
          {form === "dispute_line" ? (
            <div className="grid gap-1">
              <Label htmlFor="inv-line">Line</Label>
              <select id="inv-line" className={field} value={line} onChange={(e) => setLine(e.target.value)}>
                {lines.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.description}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {form === "adjust" ? (
            <div className="grid gap-1">
              <Label htmlFor="inv-amount">Amount (negative to deduct)</Label>
              <Input id="inv-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          ) : null}
          <div className="grid gap-1">
            <Label htmlFor="inv-note">{form === "adjust" ? "Reason" : form === "cancel" ? "Note (optional)" : "Reason"}</Label>
            <textarea id="inv-note" className={field} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {form === "adjust" ? "Record adjustment" : form === "cancel" ? "Cancel invoice" : form === "dispute_line" ? "Dispute line" : "Request changes"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => open(null)}>
              Close
            </Button>
          </div>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

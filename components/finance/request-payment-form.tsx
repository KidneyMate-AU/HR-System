"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { UploadDialog } from "@/components/documents/upload-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { prepareInvoice, submitInvoice } from "@/lib/finance/invoice-actions";
import type { InvoicePreview as Preview } from "@/lib/finance/invoice-service";
import { InvoicePreview } from "./invoice-preview";

type Row = { description: string; amount: string; receipt_version_id?: string };

export function RequestPaymentForm({
  employeeId,
  month,
  kind,
  reimbursementsAllowed,
}: {
  employeeId: string;
  month: string;
  kind: "standard" | "supplementary";
  reimbursementsAllowed: boolean;
}) {
  const router = useRouter();
  // One key per visit: a double click or a retry returns the same invoice.
  const [key] = useState(() => crypto.randomUUID());
  const [rows, setRows] = useState<Row[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [external, setExternal] = useState(false);
  const [externalNumber, setExternalNumber] = useState("");
  const [externalVersion, setExternalVersion] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const edit = (i: number, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    setPreview(null);
  };

  async function onPreview() {
    setBusy(true);
    setError(null);
    const res = await prepareInvoice({ month, kind, reimbursements: rows, idempotencyKey: key });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setPreview(res.preview ?? null);
  }

  async function onSubmit() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    const res = await submitInvoice({
      invoiceId: preview.id,
      statementTotal: preview.statementTotal,
      external: external && externalVersion ? { number: externalNumber, versionId: externalVersion } : undefined,
    });
    if (!res.ok) {
      setBusy(false);
      setError(res.error);
      if (/hours changed/i.test(res.error)) setPreview(null);
      return;
    }
    toast.success(`Invoice ${res.number} submitted`);
    router.push(`/payments?month=${month}`);
  }

  const canSubmit = !!preview && confirmed && !busy && (!external || (!!externalVersion && externalNumber.trim().length > 0));

  return (
    <section className="flex flex-col gap-4 rounded-xl border p-4">
      <h2 className="text-sm font-semibold">{kind === "supplementary" ? "Supplementary invoice" : "Invoice"}</h2>

      {reimbursementsAllowed ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Reimbursements</h3>
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <div className="grid min-w-48 flex-1 gap-1">
                <Label htmlFor={`r-desc-${i}`}>Description</Label>
                <Input id={`r-desc-${i}`} value={r.description} maxLength={200} onChange={(e) => edit(i, { description: e.target.value })} />
              </div>
              <div className="grid w-32 gap-1">
                <Label htmlFor={`r-amt-${i}`}>Amount</Label>
                <Input id={`r-amt-${i}`} inputMode="decimal" value={r.amount} onChange={(e) => edit(i, { amount: e.target.value })} />
              </div>
              {r.receipt_version_id ? (
                <span className="text-sm text-muted-foreground">Receipt attached</span>
              ) : (
                <UploadDialog
                  employeeId={employeeId}
                  triggerLabel="Attach receipt"
                  triggerVariant="outline"
                  allowedTypes={["reimbursement_receipt"]}
                  onUploaded={async (v) => {
                    edit(i, { receipt_version_id: v });
                    return { ok: true };
                  }}
                />
              )}
              <Button type="button" variant="ghost" onClick={() => { setRows((rs) => rs.filter((_, j) => j !== i)); setPreview(null); }}>
                Remove
              </Button>
            </div>
          ))}
          {rows.length < 10 ? (
            <div>
              <Button type="button" variant="outline" onClick={() => { setRows((rs) => [...rs, { description: "", amount: "" }]); setPreview(null); }}>
                Add reimbursement
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div>
        <Button type="button" variant={preview ? "outline" : "default"} disabled={busy} onClick={onPreview}>
          {preview ? "Refresh preview" : "Preview invoice"}
        </Button>
      </div>

      {preview ? (
        <>
          <InvoicePreview currency={preview.currency} total={preview.total} lines={preview.lines} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={external} onChange={(e) => setExternal(e.target.checked)} />
            I&apos;ll attach my own invoice
          </label>
          {external ? (
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid w-56 gap-1">
                <Label htmlFor="ext-number">Your invoice number</Label>
                <Input id="ext-number" value={externalNumber} maxLength={60} onChange={(e) => setExternalNumber(e.target.value)} />
              </div>
              {externalVersion ? (
                <span className="text-sm text-muted-foreground">Invoice PDF attached</span>
              ) : (
                <UploadDialog
                  employeeId={employeeId}
                  triggerLabel="Attach invoice PDF"
                  triggerVariant="outline"
                  allowedTypes={["invoice"]}
                  onUploaded={async (v) => {
                    setExternalVersion(v);
                    return { ok: true };
                  }}
                />
              )}
            </div>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            I confirm these details are accurate
          </label>
          <div>
            <Button type="button" disabled={!canSubmit} onClick={onSubmit}>
              Submit invoice
            </Button>
          </div>
        </>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}

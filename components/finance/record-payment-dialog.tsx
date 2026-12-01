"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { uploadToSignedUrlWithProgress } from "@/components/documents/upload-file";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { finalizeDocumentUpload, prepareDocumentUpload } from "@/lib/documents/actions";
import { validateUpload } from "@/lib/documents/rules";
import { recordPayment } from "@/lib/finance/payment-actions";
import { METHOD_LABELS, type PaymentMethod } from "@/lib/finance/payments";

const field = "w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm";

/** Admin form. The currency is the invoice's and can't be changed; the database re-checks everything. */
export function RecordPaymentDialog({
  invoiceId,
  employeeId,
  currency,
  outstanding,
  today,
}: {
  invoiceId: string;
  employeeId: string;
  currency: string;
  outstanding: string;
  today: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key] = useState(() => crypto.randomUUID());
  const [receiptId, setReceiptId] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    setBusy(true);
    setError(null);
    try {
      let versionId = receiptId;
      const file = f.get("receipt");
      if (!versionId && file instanceof File && file.size > 0) {
        const invalid = validateUpload({ mimeType: file.type, sizeBytes: file.size, fileName: file.name }, "document");
        if (invalid) throw new Error(invalid);
        const prep = await prepareDocumentUpload({
          employeeId, type: "transfer_receipt", title: `Transfer receipt ${get("paidOn")}`, mimeType: file.type, sizeBytes: file.size, fileName: file.name,
        });
        if (!prep.ok || !prep.uploadUrl || !prep.pendingId) throw new Error(prep.ok ? "Something went wrong. Please try again." : prep.error);
        await uploadToSignedUrlWithProgress(prep.uploadUrl, file, () => {});
        const done = await finalizeDocumentUpload(prep.pendingId);
        if (!done.ok || !done.versionId) throw new Error(done.ok ? "Something went wrong. Please try again." : done.error);
        versionId = done.versionId;
        setReceiptId(versionId);
      }
      const res = await recordPayment({
        invoiceId, idempotencyKey: key, currency,
        paidOn: get("paidOn"), method: get("method") as PaymentMethod, amountSent: get("amountSent"),
        amountReceived: get("amountReceived"), recipientCurrency: get("recipientCurrency"), audDebited: get("audDebited"),
        fxRate: get("fxRate"), fees: get("fees"), feeCurrency: get("feeCurrency"),
        transactionRef: get("transactionRef"), notes: get("notes"), receiptVersionId: versionId ?? undefined,
      });
      if (!res.ok) throw new Error(res.error);
      toast.success("Payment recorded");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const input = (name: string, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="grid gap-1">
      <Label htmlFor={`rp-${name}`}>{label}</Label>
      <Input id={`rp-${name}`} name={name} {...props} />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
      <DialogTrigger render={<Button />}>Record payment</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-3" noValidate>
          <DialogHeader>
            <DialogTitle>Record payment</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Outstanding: {currency} {outstanding}. Payments are in {currency}; the amount can&apos;t exceed the outstanding balance.
          </p>
          <div className="grid grid-cols-2 gap-3">
            {input("amountSent", `Amount sent (${currency})`, { inputMode: "decimal", required: true })}
            {input("paidOn", "Payment date", { type: "date", defaultValue: today, required: true })}
          </div>
          <div className="grid gap-1">
            <Label htmlFor="rp-method">Method</Label>
            <select id="rp-method" name="method" className={field} defaultValue="bank_transfer">
              {(Object.keys(METHOD_LABELS) as PaymentMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {input("amountReceived", "Amount received", { inputMode: "decimal" })}
            {input("recipientCurrency", "Received currency", { maxLength: 3 })}
            {input("audDebited", "AUD debited", { inputMode: "decimal" })}
            {input("fxRate", "FX rate", { inputMode: "decimal" })}
            {input("fees", "Fees", { inputMode: "decimal" })}
            {input("feeCurrency", "Fee currency", { maxLength: 3 })}
          </div>
          {input("transactionRef", "Transaction reference", { maxLength: 200 })}
          {input("notes", "Note (shown to the contractor)", { maxLength: 1000 })}
          <div className="grid gap-1">
            <Label htmlFor="rp-receipt">Transfer receipt (kept private; the contractor sees only that evidence is on file)</Label>
            <input id="rp-receipt" name="receipt" type="file" accept=".pdf,.png,.jpg,.jpeg" className="text-sm" />
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" disabled={busy}>{busy ? "Recording…" : "Record payment"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

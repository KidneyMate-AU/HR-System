"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/auth/actions";
import type { BankDetails } from "@/lib/finance/bank-details";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export type BankSummary = {
  last4: string | null;
  approvedOn: string | null;
  pendingId?: string | null;
  pendingLast4: string | null;
};

const FIELD_LABELS: Record<keyof BankDetails, string> = {
  holderName: "Account holder",
  bankName: "Bank",
  branch: "Branch",
  accountNumber: "Account number",
  swiftBic: "SWIFT/BIC",
  routing: "Routing",
};
const mask = (last4: string | null) => (last4 ? `Account ending ${last4}` : "No approved bank details");

/** Admin: the masked value, the pending change with Approve/Reject, and Reveal (audited). */
export function BankDetailsPanel({
  employeeId,
  summary,
  decide,
  reveal,
}: {
  employeeId: string;
  summary: BankSummary;
  decide: (id: string, approve: boolean, note?: string) => Promise<ActionResult>;
  reveal: (employeeId: string) => Promise<{ ok: true; details: BankDetails } | { ok: false; error: string }>;
}) {
  const [pending, startTransition] = useTransition();
  const [details, setDetails] = useState<BankDetails | null>(null);

  function decideChange(approve: boolean) {
    startTransition(async () => {
      const r = await decide(summary.pendingId as string, approve);
      if (r.ok) toast.success(approve ? "Bank details approved" : "Change rejected");
      else toast.error(r.error);
    });
  }
  function onReveal() {
    startTransition(async () => {
      const r = await reveal(employeeId);
      if (r.ok) setDetails(r.details);
      else toast.error(r.error);
    });
  }

  return (
    <section className="flex max-w-2xl flex-col gap-3 rounded-lg border p-3 text-sm">
      <h2 className="font-medium">Banking</h2>
      <p>
        {mask(summary.last4)}
        {summary.approvedOn ? <span className="text-muted-foreground"> · approved {summary.approvedOn}</span> : null}
      </p>
      {summary.last4 ? (
        details ? (
          <dl className="grid gap-2 sm:grid-cols-2">
            {Object.entries(details).map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted-foreground">{FIELD_LABELS[k as keyof BankDetails]}</dt>
                <dd className="break-words font-medium">{v || "—"}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <div>
            <Button variant="outline" size="sm" onClick={onReveal} disabled={pending}>Reveal (logged)</Button>
          </div>
        )
      ) : null}
      {summary.pendingId ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted p-2">
          <span>Pending change: account ending {summary.pendingLast4}</span>
          <Button size="sm" onClick={() => decideChange(true)} disabled={pending}>Approve</Button>
          <Button size="sm" variant="outline" onClick={() => decideChange(false)} disabled={pending}>Reject</Button>
        </div>
      ) : null}
    </section>
  );
}

/** Contractor: the masked value and a dialog to request a change (an admin approves it). */
export function PaymentDetails({
  summary,
  action,
}: {
  summary: BankSummary;
  action: (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const r = await action(null, fd);
      if (r.ok) {
        setOpen(false);
        setErrors({});
        toast.success("Change requested. An administrator will review it.");
      } else {
        setErrors(r.fieldErrors ?? {});
        toast.error(r.error);
      }
    });
  }

  const field = (name: string, label: string, props: React.ComponentProps<"input"> = {}) => (
    <Field data-invalid={!!errors[name]}>
      <FieldLabel htmlFor={`bank-${name}`}>{label}</FieldLabel>
      <Input id={`bank-${name}`} name={name} disabled={pending} autoComplete="off" {...props} />
      <FieldError errors={errors[name] ? [{ message: errors[name] }] : []} />
    </Field>
  );

  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        {mask(summary.last4)}
        {summary.pendingLast4 ? <span className="text-muted-foreground"> · change to account ending {summary.pendingLast4} awaiting approval</span> : null}
      </p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger render={<Button variant="outline" size="sm" className="w-fit" disabled={!!summary.pendingLast4} />}>
          Request change
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request a change to payment details</DialogTitle>
            <DialogDescription>An administrator must approve it before it is used.</DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} noValidate>
            <FieldGroup>
              {field("holderName", "Account holder name")}
              {field("bankName", "Bank name")}
              {field("branch", "Branch")}
              {field("accountNumber", "Account number")}
              {field("swiftBic", "SWIFT/BIC")}
              {field("routing", "Routing number")}
              <Button type="submit" disabled={pending}>{pending ? "Sending…" : "Send for approval"}</Button>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

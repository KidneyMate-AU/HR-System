"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/auth/actions";
import { ADDITIONAL_POLICY_LABELS, FEE_METHOD_LABELS, TARGET_BASIS_LABELS, formatMoney } from "@/lib/finance/fees";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** One terms row with numerics as the SQL strings (selected with ::text). */
export type FeeTermsRow = {
  id: string;
  effective_from: string;
  method: keyof typeof FEE_METHOD_LABELS;
  monthly_fee: string | null;
  hourly_rate: string | null;
  currency: string;
  weekly_target_hours: string | null;
  monthly_target_hours: string | null;
  target_basis: keyof typeof TARGET_BASIS_LABELS;
  additional_hours_policy: keyof typeof ADDITIONAL_POLICY_LABELS;
  additional_rate: string | null;
  reimbursements_allowed: boolean;
  payment_terms_days: number | null;
  reason: string;
  agreementLabel: string | null;
  createdBy: string;
  createdOn: string;
};
export type MonthTargetRow = { month: string; target_hours: string; reason: string; createdBy: string };
type Action = (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;

const selectClass = "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm";
const textareaClass = "rounded-lg border bg-background px-2.5 py-1.5 text-sm";
// Display only: drop trailing zeros past 2 decimals ("200.0000" → "200.00"), and all of them for hours.
const rate = (v: string, cur: string) => formatMoney(v.replace(/(\.\d\d\d*?)0+$/, "$1"), cur);
const hours = (v: string) => v.replace(/\.?0+$/, "");

const DESCRIBE: [keyof FeeTermsRow, string, (v: never, r: FeeTermsRow) => string][] = [
  ["method", "Method", (v: FeeTermsRow["method"]) => FEE_METHOD_LABELS[v]],
  ["monthly_fee", "Monthly fee", (v: string | null, r) => (v ? formatMoney(v, r.currency) : "—")],
  ["hourly_rate", "Hourly rate", (v: string | null, r) => (v ? `${rate(v, r.currency)}/h` : "—")],
  ["currency", "Currency", (v: string) => v],
  ["monthly_target_hours", "Monthly target", (v: string | null) => (v ? `${hours(v)} h` : "—")],
  ["weekly_target_hours", "Weekly target", (v: string | null) => (v ? `${hours(v)} h` : "—")],
  ["target_basis", "Target basis", (v: FeeTermsRow["target_basis"]) => TARGET_BASIS_LABELS[v]],
  ["additional_hours_policy", "Additional hours", (v: FeeTermsRow["additional_hours_policy"]) => ADDITIONAL_POLICY_LABELS[v]],
  ["additional_rate", "Additional rate", (v: string | null, r) => (v ? `${rate(v, r.currency)}/h` : "—")],
  ["reimbursements_allowed", "Reimbursements", (v: boolean) => (v ? "Allowed" : "Not allowed")],
  ["payment_terms_days", "Payment terms", (v: number | null) => (v === null ? "Organisation default" : `${v} days`)],
  ["agreementLabel", "Agreement", (v: string | null) => v ?? "—"],
];

function changes(row: FeeTermsRow, prev: FeeTermsRow | undefined): string[] {
  if (!prev) return ["Initial terms"];
  const out = DESCRIBE.filter(([k]) => row[k] !== prev[k]).map(
    ([k, label, f]) => `${label}: ${f(prev[k] as never, prev)} → ${f(row[k] as never, row)}`,
  );
  return out.length ? out : ["No change"];
}

function summary(r: FeeTermsRow): string {
  const fee = r.method === "hourly" ? `${rate(r.hourly_rate ?? "0", r.currency)}/h` : formatMoney(r.monthly_fee ?? "0", r.currency);
  const target = r.target_basis === "calendar"
    ? `${hours(r.weekly_target_hours ?? "0")} h/week`
    : r.target_basis === "agreed" ? "agreed monthly" : r.monthly_target_hours ? `${hours(r.monthly_target_hours)} h/month` : "no target";
  return `${FEE_METHOD_LABELS[r.method]} · ${fee} · ${target}`;
}

function useFormAction(action: Action, onDone: () => void, success: string) {
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const r = await action(null, fd);
      if (r.ok) {
        setErrors({});
        onDone();
        toast.success(success);
      } else {
        setErrors(r.fieldErrors ?? {});
        toast.error(r.error);
      }
    });
  }
  const error = (name: string) => <FieldError errors={errors[name] ? [{ message: errors[name] }] : []} />;
  return { pending, errors, onSubmit, error };
}

/** Admin "Service fees" tab: insert-only history (newest first) and new terms / agreed month targets. */
export function ServiceFeeTerms({
  employeeId,
  rows,
  monthTargets,
  agreements,
  createAction,
  setTargetAction,
}: {
  employeeId: string;
  rows: FeeTermsRow[];
  monthTargets: MonthTargetRow[];
  agreements: { id: string; label: string }[];
  createAction: Action;
  setTargetAction: Action;
}) {
  const latest = rows[0];
  const usesAgreed = rows.some((r) => r.target_basis === "agreed");
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium">Service fee terms</h2>
        <NewTermsDialog employeeId={employeeId} latest={latest} agreements={agreements} action={createAction} />
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No service fee terms yet. Add the terms from the agreement.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Effective from</TableHead>
              <TableHead>Terms</TableHead>
              <TableHead>What changed</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>By</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={r.id} className="align-top">
                <TableCell className="whitespace-nowrap font-medium">{r.effective_from}</TableCell>
                <TableCell className="min-w-48 whitespace-normal">{summary(r)}</TableCell>
                <TableCell className="min-w-56 whitespace-normal">
                  <ul className="flex flex-col gap-0.5">
                    {changes(r, rows[i + 1]).map((c) => <li key={c}>{c}</li>)}
                  </ul>
                </TableCell>
                <TableCell className="min-w-48 whitespace-normal">{r.reason}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {r.createdBy}
                  <div className="text-xs text-muted-foreground">{r.createdOn}</div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {usesAgreed ? (
        <section className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-medium">Agreed monthly targets</h3>
            <MonthTargetDialog employeeId={employeeId} action={setTargetAction} />
          </div>
          {monthTargets.length === 0 ? (
            <p className="text-muted-foreground">None yet. Months without an agreed target cannot be calculated.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {monthTargets.map((t) => (
                <li key={t.month}>
                  <span className="font-medium">{t.month.slice(0, 7)}</span>: {hours(t.target_hours)} h
                  <span className="text-muted-foreground"> · {t.reason} · {t.createdBy}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

function NewTermsDialog({
  employeeId,
  latest,
  agreements,
  action,
}: {
  employeeId: string;
  latest: FeeTermsRow | undefined;
  agreements: { id: string; label: string }[];
  action: Action;
}) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<string>(latest?.method ?? "proportional_monthly");
  const [basis, setBasis] = useState<string>(latest?.target_basis ?? "fixed");
  const [policy, setPolicy] = useState<string>(latest?.additional_hours_policy ?? "standard_rate");
  const { pending, onSubmit, error } = useFormAction(action, () => setOpen(false), "Service fee terms added");

  const input = (name: string, label: string, props: React.ComponentProps<"input"> = {}, hint?: string) => (
    <Field>
      <FieldLabel htmlFor={`fee-${name}`}>{label}</FieldLabel>
      <Input id={`fee-${name}`} name={name} disabled={pending} autoComplete="off" {...props} />
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
      {error(name)}
    </Field>
  );
  const select = (name: string, label: string, items: Record<string, string>, value: string, set: (v: string) => void) => (
    <Field>
      <FieldLabel htmlFor={`fee-${name}`}>{label}</FieldLabel>
      <select id={`fee-${name}`} name={name} value={value} onChange={(e) => set(e.target.value)} disabled={pending} className={selectClass}>
        {Object.entries(items).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {error(name)}
    </Field>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" />}>New terms</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New service fee terms</DialogTitle>
          <DialogDescription>
            Terms are never edited. New terms apply from their effective date; issued invoices keep the terms they were
            calculated with.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate>
          <input type="hidden" name="employeeId" value={employeeId} />
          <FieldGroup>
            {input("effectiveFrom", "Effective from", { type: "date", required: true })}
            {select("method", "Calculation method", FEE_METHOD_LABELS, method, setMethod)}
            {input("currency", "Currency", { defaultValue: latest?.currency ?? "", maxLength: 3, placeholder: "BDT" })}
            {method === "hourly"
              ? input("hourlyRate", "Hourly rate", { inputMode: "decimal", defaultValue: latest?.hourly_rate ?? "" })
              : input("monthlyFee", "Monthly fee", { inputMode: "decimal", defaultValue: latest?.monthly_fee ?? "" },
                  method === "fixed_monthly" ? "Paid in full regardless of hours, pro-rated by days for part months." : undefined)}
            {select("targetBasis", "Target basis", TARGET_BASIS_LABELS, basis, setBasis)}
            {input("weeklyTargetHours", "Weekly target hours", { inputMode: "decimal", defaultValue: latest?.weekly_target_hours ?? "" },
              basis === "calendar" ? "Monthly target = weekly hours × weekdays in the month ÷ 5." : undefined)}
            {basis !== "calendar"
              ? input("monthlyTargetHours", "Monthly target hours", { inputMode: "decimal", defaultValue: latest?.monthly_target_hours ?? "" },
                  basis === "agreed" ? "Required for proportional fees; each month's agreed target is used when set." : undefined)
              : null}
            {select("additionalHoursPolicy", "Hours above the target", ADDITIONAL_POLICY_LABELS, policy, setPolicy)}
            {policy === "separate_rate"
              ? input("additionalRate", "Additional-hours rate (per hour)", { inputMode: "decimal", defaultValue: latest?.additional_rate ?? "" })
              : null}
            {input("paymentTermsDays", "Payment terms (days)", { inputMode: "numeric", defaultValue: latest?.payment_terms_days ?? "" },
              "Leave blank to use the organisation default.")}
            <Field orientation="horizontal">
              <input id="fee-reimbursementsAllowed" name="reimbursementsAllowed" type="checkbox" disabled={pending}
                defaultChecked={latest?.reimbursements_allowed ?? true} className="size-4" />
              <FieldLabel htmlFor="fee-reimbursementsAllowed">Reimbursements allowed</FieldLabel>
            </Field>
            {agreements.length ? (
              <Field>
                <FieldLabel htmlFor="fee-agreementId">Agreement or variation</FieldLabel>
                <select id="fee-agreementId" name="agreementId" defaultValue="" disabled={pending} className={selectClass}>
                  <option value="">None</option>
                  {agreements.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                </select>
              </Field>
            ) : null}
            <Field>
              <FieldLabel htmlFor="fee-reason">Reason</FieldLabel>
              <textarea id="fee-reason" name="reason" rows={2} maxLength={500} disabled={pending} className={textareaClass} />
              {error("reason")}
            </Field>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Add terms"}</Button>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MonthTargetDialog({ employeeId, action }: { employeeId: string; action: Action }) {
  const [open, setOpen] = useState(false);
  const { pending, onSubmit, error } = useFormAction(action, () => setOpen(false), "Agreed target saved");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>Set month target</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Agreed monthly target</DialogTitle>
          <DialogDescription>The explicitly agreed service hours for one calendar month. It cannot be edited later.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate>
          <input type="hidden" name="employeeId" value={employeeId} />
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="mt-month">Month</FieldLabel>
              <Input id="mt-month" name="month" type="month" disabled={pending} />
              {error("month")}
            </Field>
            <Field>
              <FieldLabel htmlFor="mt-hours">Target hours</FieldLabel>
              <Input id="mt-hours" name="targetHours" inputMode="decimal" disabled={pending} />
              {error("targetHours")}
            </Field>
            <Field>
              <FieldLabel htmlFor="mt-reason">Reason</FieldLabel>
              <textarea id="mt-reason" name="reason" rows={2} maxLength={500} disabled={pending} className={textareaClass} />
              {error("reason")}
            </Field>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save target"}</Button>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export type LegalEntityValues = {
  legalName: string;
  abn: string;
  acn: string;
  companyAddress: string;
  registeredCountry: string;
  signatoryName: string;
  signatoryTitle: string;
  gstStatus: string;
  billingEmail: string;
  reportingCurrency: string;
  defaultPaymentTermsDays: string;
  invoiceNumberPattern: string;
  invoiceRequestOpensDaysBefore: string;
};

const FIELDS: { name: keyof LegalEntityValues; label: string; hint?: string }[] = [
  { name: "legalName", label: "Legal name" },
  { name: "abn", label: "ABN", hint: "Optional. Never generated." },
  { name: "acn", label: "ACN", hint: "Optional. Never generated." },
  { name: "companyAddress", label: "Registered address" },
  { name: "registeredCountry", label: "Registered country (code)" },
  { name: "signatoryName", label: "Signatory name" },
  { name: "signatoryTitle", label: "Signatory title" },
  { name: "billingEmail", label: "Billing email" },
  { name: "reportingCurrency", label: "Reporting currency" },
  { name: "defaultPaymentTermsDays", label: "Default payment terms (days)" },
  { name: "invoiceNumberPattern", label: "Invoice number pattern" },
  { name: "invoiceRequestOpensDaysBefore", label: "Invoice request opens (days before period end)" },
];

export function LegalEntityForm({
  values,
  blockers,
  action,
}: {
  values: LegalEntityValues;
  blockers: string[];
  action: (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;
}) {
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const r = await action(null, fd);
      if (r.ok) {
        setErrors({});
        toast.success("Legal entity details saved");
      } else {
        setErrors(r.fieldErrors ?? {});
        toast.error(r.error);
      }
    });
  }

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      {blockers.length ? (
        <div role="status" className="rounded-lg border border-amber-500/50 p-3 text-sm">
          <p className="font-medium">Required before issuing agreements or invoices:</p>
          <ul className="list-disc pl-5">
            {blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <form onSubmit={onSubmit} noValidate>
        <FieldGroup>
          {FIELDS.map(({ name, label, hint }) => (
            <Field key={name} data-invalid={!!errors[name]}>
              <FieldLabel htmlFor={`entity-${name}`}>{label}</FieldLabel>
              <Input id={`entity-${name}`} name={name} defaultValue={values[name]} disabled={pending} aria-invalid={!!errors[name]} />
              {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
              <FieldError errors={errors[name] ? [{ message: errors[name] }] : []} />
            </Field>
          ))}
          <Field>
            <FieldLabel htmlFor="entity-gstStatus">GST status</FieldLabel>
            <select
              id="entity-gstStatus"
              name="gstStatus"
              defaultValue={values.gstStatus}
              disabled={pending}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
            >
              <option value="unknown">Unknown</option>
              <option value="registered">Registered</option>
              <option value="not_registered">Not registered</option>
            </select>
          </Field>
          <div>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</Button>
          </div>
        </FieldGroup>
      </form>
    </div>
  );
}

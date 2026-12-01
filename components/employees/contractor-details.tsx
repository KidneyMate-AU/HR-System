"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/auth/actions";
import { BUSINESS_STATUS_LABELS, PAYMENT_METHOD_LABELS } from "@/lib/employees/schema";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export type ContractorValues = {
  legalName: string;
  taxResidency: string;
  businessStatus: string;
  businessName: string;
  taxIdentifiers: string;
  serviceTitle: string;
  serviceScope: string;
  agreementReference: string;
  preferredPaymentMethod: string;
};

const selectClass = "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm";

export function ContractorDetails({
  values,
  action,
}: {
  values: ContractorValues;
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
        toast.success("Contractor details saved");
      } else {
        setErrors(r.fieldErrors ?? {});
        toast.error(r.error);
      }
    });
  }

  const input = (name: keyof ContractorValues, label: string, props: React.ComponentProps<"input"> = {}) => (
    <Field data-invalid={!!errors[name]}>
      <FieldLabel htmlFor={`contractor-${name}`}>{label}</FieldLabel>
      <Input id={`contractor-${name}`} name={name} defaultValue={values[name]} disabled={pending} {...props} />
      <FieldError errors={errors[name] ? [{ message: errors[name] }] : []} />
    </Field>
  );
  const select = (name: "businessStatus" | "preferredPaymentMethod", label: string, items: Record<string, string>) => (
    <Field>
      <FieldLabel htmlFor={`contractor-${name}`}>{label}</FieldLabel>
      <select id={`contractor-${name}`} name={name} defaultValue={values[name]} disabled={pending} className={selectClass}>
        <option value="">Not set</option>
        {Object.entries(items).map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
    </Field>
  );

  return (
    <form onSubmit={onSubmit} className="max-w-2xl">
      <FieldGroup>
        {input("legalName", "Legal name")}
        {input("taxResidency", "Tax residency (country code)", { maxLength: 2, autoCapitalize: "characters" })}
        {select("businessStatus", "Business status", BUSINESS_STATUS_LABELS)}
        {input("businessName", "Business name")}
        <Field data-invalid={!!errors.taxIdentifiers}>
          <FieldLabel htmlFor="contractor-taxIdentifiers">Tax identifiers</FieldLabel>
          <textarea
            id="contractor-taxIdentifiers"
            name="taxIdentifiers"
            rows={3}
            defaultValue={values.taxIdentifiers}
            disabled={pending}
            placeholder="TIN: 123456789"
            className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm"
          />
          <FieldError errors={errors.taxIdentifiers ? [{ message: errors.taxIdentifiers }] : []} />
        </Field>
        {input("serviceTitle", "Service title")}
        <Field>
          <FieldLabel htmlFor="contractor-serviceScope">Service scope</FieldLabel>
          <textarea
            id="contractor-serviceScope"
            name="serviceScope"
            rows={4}
            defaultValue={values.serviceScope}
            disabled={pending}
            className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm"
          />
        </Field>
        {input("agreementReference", "Agreement reference")}
        {select("preferredPaymentMethod", "Preferred payment method", PAYMENT_METHOD_LABELS)}
        <div>
          <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save contractor details"}</Button>
        </div>
      </FieldGroup>
    </form>
  );
}

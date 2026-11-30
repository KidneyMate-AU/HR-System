"use client";

import { useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/auth/actions";
import { organisationSchema, type OrganisationInput } from "@/lib/settings/schema";
import { SUPPORTED_TIMEZONES } from "@/lib/time/zones";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type OrganisationValues = {
  orgName: string;
  legalName: string;
  abn: string;
  companyAddress: string;
  companyEmail: string;
  companyPhone: string;
  website: string;
  signatoryName: string;
  signatoryTitle: string;
  brandAccent: string;
  reportingTz: string;
};

type Props = {
  values: OrganisationValues;
  action: (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;
};

const TEXT_FIELDS: { name: keyof OrganisationValues; label: string; type?: string }[] = [
  { name: "orgName", label: "Organisation name" },
  { name: "legalName", label: "Legal name" },
  { name: "abn", label: "ABN" },
  { name: "companyAddress", label: "Company address" },
  { name: "companyEmail", label: "Company email", type: "email" },
  { name: "companyPhone", label: "Company phone", type: "tel" },
  { name: "website", label: "Website", type: "url" },
  { name: "signatoryName", label: "Signatory name" },
  { name: "signatoryTitle", label: "Signatory title" },
  { name: "brandAccent", label: "Brand accent colour" },
];

export function OrganisationForm({ values, action }: Props) {
  const [pending, startTransition] = useTransition();
  const form = useForm<OrganisationInput>({
    resolver: zodResolver(organisationSchema),
    defaultValues: values as OrganisationInput,
  });
  const { errors } = form.formState;

  function onSubmit(data: OrganisationInput) {
    const fd = new FormData();
    for (const [key, value] of Object.entries(data)) fd.set(key, value ?? "");
    startTransition(async () => {
      const result = await action(null, fd);
      if (result.ok) {
        toast.success("Organisation details saved");
        form.reset(data);
        return;
      }
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        form.setError(name as keyof OrganisationInput, { message });
      }
      toast.error(result.error);
    });
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="max-w-2xl">
      <FieldGroup>
        {TEXT_FIELDS.map(({ name, label, type }) => (
          <Field key={name} data-invalid={!!errors[name]}>
            <FieldLabel htmlFor={`org-${name}`}>{label}</FieldLabel>
            <Input
              id={`org-${name}`}
              type={type}
              disabled={pending}
              aria-invalid={!!errors[name]}
              {...form.register(name)}
            />
            <FieldError errors={[errors[name]]} />
          </Field>
        ))}
        <Field data-invalid={!!errors.reportingTz}>
          <FieldLabel htmlFor="org-reportingTz">Reporting time zone</FieldLabel>
          <Controller
            control={form.control}
            name="reportingTz"
            render={({ field }) => (
              <Select
                value={field.value}
                onValueChange={(v) => v && field.onChange(v)}
                disabled={pending}
              >
                <SelectTrigger id="org-reportingTz" className="w-full">
                  <SelectValue>
                    {(v: string) => SUPPORTED_TIMEZONES.find((z) => z.id === v)?.label ?? v}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {SUPPORTED_TIMEZONES.map((z) => (
                    <SelectItem key={z.id} value={z.id}>
                      {z.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <FieldError errors={[errors.reportingTz]} />
        </Field>
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

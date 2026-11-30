"use client";

import { useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/auth/actions";
import { PERSONAL_DETAIL_COLUMNS, personalDetailsSchema, type PersonalDetails } from "@/lib/employees/schema";

export type PersonalDetailsValues = Record<keyof PersonalDetails, string>;

type Props = {
  values: PersonalDetailsValues;
  action: (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;
};

const FIELDS: {
  name: keyof PersonalDetails;
  label: string;
  type?: string;
  description?: string;
}[] = [
  { name: "preferredName", label: "Preferred name" },
  { name: "phone", label: "Phone", type: "tel" },
  { name: "dateOfBirth", label: "Date of birth", type: "date" },
  { name: "addressLine1", label: "Address line 1" },
  { name: "addressLine2", label: "Address line 2" },
  { name: "city", label: "City or suburb" },
  { name: "stateRegion", label: "State or region" },
  { name: "postcode", label: "Postcode" },
  { name: "country", label: "Country", description: "Two-letter code, such as AU or BD." },
  { name: "linkedinUrl", label: "LinkedIn", type: "url" },
  { name: "portfolioUrl", label: "Portfolio", type: "url" },
];

// The raw resolver validates and hands back the strings as typed; the action parses them.
const resolver = zodResolver(personalDetailsSchema, undefined, {
  raw: true,
}) as unknown as Resolver<PersonalDetailsValues>;

export function PersonalDetailsForm({ values, action }: Props) {
  const [pending, startTransition] = useTransition();
  const form = useForm<PersonalDetailsValues>({ resolver, defaultValues: values });
  const { errors } = form.formState;

  function onSubmit(data: PersonalDetailsValues) {
    // Every field is sent: the action only writes the keys it receives.
    const fd = new FormData();
    for (const key of Object.keys(PERSONAL_DETAIL_COLUMNS) as (keyof PersonalDetails)[]) {
      fd.set(key, data[key] ?? "");
    }
    startTransition(async () => {
      const result = await action(null, fd);
      if (result.ok) {
        toast.success("Personal details saved");
        form.reset(data);
        return;
      }
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        if (name in PERSONAL_DETAIL_COLUMNS) form.setError(name as keyof PersonalDetails, { message });
      }
      toast.error(result.error);
    });
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="max-w-2xl">
      <FieldGroup>
        {FIELDS.map(({ name, label, type, description }) => (
          <Field key={name} data-invalid={!!errors[name]}>
            <FieldLabel htmlFor={`personal-${name}`}>{label}</FieldLabel>
            <Input
              id={`personal-${name}`}
              type={type}
              disabled={pending}
              aria-invalid={!!errors[name]}
              {...form.register(name)}
            />
            {description ? <FieldDescription>{description}</FieldDescription> : null}
            <FieldError errors={[errors[name]]} />
          </Field>
        ))}
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save personal details"}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

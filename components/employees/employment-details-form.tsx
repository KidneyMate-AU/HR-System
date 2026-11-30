"use client";

import { useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ActionResult } from "@/lib/auth/actions";
import { COMPENSATION_PERIOD_LABELS, EMPLOYMENT_TYPE_LABELS } from "@/lib/employees/labels";
import { terms, ENGAGEMENT_TYPES } from "@/lib/terms";
import { employmentDetailsSchema } from "@/lib/employees/schema";

export type EmploymentDetailsValues = {
  jobTitle: string;
  departmentId: string;
  employmentType: string;
  engagementType: string;
  startDate: string;
  endDate: string;
  weeklyHours: string;
  compensationAmount: string;
  compensationCurrency: string;
  compensationPeriod: string;
  probationMonths: string;
};

type Props = {
  values: EmploymentDetailsValues;
  /** Active departments, plus the employee's current one even if it has been archived. */
  departments: { id: string; name: string; archived: boolean }[];
  action: (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;
};

type TextName = Exclude<keyof EmploymentDetailsValues, "departmentId" | "employmentType" | "engagementType" | "compensationPeriod">;
type SelectName = "departmentId" | "employmentType" | "engagementType" | "compensationPeriod";

// The raw resolver validates and hands back the strings as typed; the action parses them.
const resolver = zodResolver(employmentDetailsSchema, undefined, {
  raw: true,
}) as unknown as Resolver<EmploymentDetailsValues>;

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

export function EmploymentDetailsForm({ values, departments, action }: Props) {
  const [pending, startTransition] = useTransition();
  const form = useForm<EmploymentDetailsValues>({ resolver, defaultValues: values });
  const { errors } = form.formState;

  function onSubmit(data: EmploymentDetailsValues) {
    const fd = new FormData();
    for (const [key, value] of Object.entries(data)) fd.set(key, value ?? "");
    startTransition(async () => {
      const result = await action(null, fd);
      if (result.ok) {
        toast.success("Employment details saved");
        form.reset(data);
        return;
      }
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        if (name in values) form.setError(name as keyof EmploymentDetailsValues, { message });
      }
      toast.error(result.error);
    });
  }

  function text(name: TextName, label: string, props: React.ComponentProps<typeof Input> = {}, description?: string) {
    return (
      <Field data-invalid={!!errors[name]}>
        <FieldLabel htmlFor={`employment-${name}`}>{label}</FieldLabel>
        <Input
          id={`employment-${name}`}
          disabled={pending}
          aria-invalid={!!errors[name]}
          {...props}
          {...form.register(name)}
        />
        {description ? <FieldDescription>{description}</FieldDescription> : null}
        <FieldError errors={[errors[name]]} />
      </Field>
    );
  }

  function select(name: SelectName, label: string, items: { value: string; label: string }[], placeholder: string) {
    return (
      <Field data-invalid={!!errors[name]}>
        <FieldLabel htmlFor={`employment-${name}`}>{label}</FieldLabel>
        <Controller
          control={form.control}
          name={name}
          render={({ field }) => (
            <Select value={field.value || null} onValueChange={(v) => v && field.onChange(v)} disabled={pending}>
              <SelectTrigger id={`employment-${name}`} className="w-full" aria-invalid={!!errors[name]}>
                <SelectValue>
                  {(v: string | null) => items.find((i) => i.value === v)?.label ?? placeholder}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {items.map((i) => (
                  <SelectItem key={i.value} value={i.value}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
        <FieldError errors={[errors[name]]} />
      </Field>
    );
  }

  const departmentItems = departments.map((d) => ({
    value: d.id,
    label: d.archived ? `${d.name} (archived)` : d.name,
  }));

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="max-w-2xl">
      <FieldGroup>
        {text("jobTitle", "Job title")}
        {select("departmentId", "Department", departmentItems, "Choose a department")}
        {select(
          "engagementType",
          "Type",
          ENGAGEMENT_TYPES.map((t) => ({ value: t, label: terms(t).person })),
          "Choose a type",
        )}
        {select("employmentType", "Employment type", options(EMPLOYMENT_TYPE_LABELS), "Choose an employment type")}
        <div className="grid gap-4 sm:grid-cols-2">
          {text("startDate", "Start date", { type: "date" })}
          {text("endDate", "End date", { type: "date" }, "Leave blank for an ongoing role.")}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {text("weeklyHours", "Weekly hours", { inputMode: "decimal" })}
          {text("probationMonths", "Probation (months)", { inputMode: "numeric" })}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {text("compensationAmount", "Compensation", { inputMode: "decimal" })}
          {text("compensationCurrency", "Currency", { maxLength: 3, autoCapitalize: "characters" })}
          {select("compensationPeriod", "Pay period", options(COMPENSATION_PERIOD_LABELS), "Choose a pay period")}
        </div>
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save employment details"}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

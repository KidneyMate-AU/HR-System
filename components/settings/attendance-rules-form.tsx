"use client";

import { useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/auth/actions";
import { attendanceRulesSchema, type AttendanceRules } from "@/lib/attendance/rules-config";

const FIELDS: { name: keyof AttendanceRules; label: string }[] = [
  { name: "lateToleranceMinutes", label: "Late tolerance (minutes)" },
  { name: "earlyLeaveToleranceMinutes", label: "Early-leave tolerance (minutes)" },
  { name: "minHours", label: "Minimum hours per day" },
  { name: "maxHours", label: "Maximum hours per day" },
  { name: "autoCloseAfterHours", label: "Auto-close open sessions after (hours)" },
];

type Props = {
  values: AttendanceRules;
  action: (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;
};

export function AttendanceRulesForm({ values, action }: Props) {
  const [pending, startTransition] = useTransition();
  const form = useForm<AttendanceRules>({
    resolver: zodResolver(attendanceRulesSchema) as unknown as Resolver<AttendanceRules>,
    defaultValues: values,
  });
  const { errors } = form.formState;

  function onSubmit(data: AttendanceRules) {
    const fd = new FormData();
    for (const [key, value] of Object.entries(data)) fd.set(key, String(value));
    startTransition(async () => {
      const result = await action(null, fd);
      if (result.ok) {
        toast.success("Attendance rules saved");
        form.reset(data);
        return;
      }
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        if (name in values) form.setError(name as keyof AttendanceRules, { message });
      }
      toast.error(result.error);
    });
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="max-w-2xl">
      <FieldGroup>
        {FIELDS.map(({ name, label }) => (
          <Field key={name} data-invalid={!!errors[name]}>
            <FieldLabel htmlFor={`att-${name}`}>{label}</FieldLabel>
            <Input
              id={`att-${name}`}
              type="number"
              inputMode="decimal"
              step="any"
              disabled={pending}
              aria-invalid={!!errors[name]}
              {...form.register(name, { valueAsNumber: true })}
            />
            <FieldError errors={[errors[name]]} />
          </Field>
        ))}
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

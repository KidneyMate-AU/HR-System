"use client";

import { useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type Path, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/auth/actions";
import { attendanceRulesSchema, type AttendanceRules } from "@/lib/attendance/rules-config";

type NumberKey = Exclude<keyof AttendanceRules, "absoluteRange">;

const FIELDS: { name: NumberKey; label: string }[] = [
  { name: "clockOnToleranceMin", label: "Clock-on tolerance (minutes)" },
  { name: "clockOffToleranceMin", label: "Clock-off tolerance (minutes)" },
  { name: "durationToleranceMin", label: "Daily duration tolerance (minutes)" },
  { name: "missingClockOffAfterFinishMin", label: "Flag missing clock-off after scheduled finish (minutes)" },
  { name: "missingClockOffNoScheduleHours", label: "Flag missing clock-off with no schedule after (hours)" },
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
    for (const { name } of FIELDS) fd.set(name, String(data[name]));
    fd.set("absoluteEnabled", String(data.absoluteRange.enabled));
    fd.set("absoluteMinHours", String(data.absoluteRange.minHours));
    fd.set("absoluteMaxHours", String(data.absoluteRange.maxHours));
    startTransition(async () => {
      const result = await action(null, fd);
      if (result.ok) {
        toast.success("Attendance rules saved");
        form.reset(data);
        return;
      }
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        form.setError((name === "absoluteRange" ? "absoluteRange.minHours" : name) as Path<AttendanceRules>, { message });
      }
      toast.error(result.error);
    });
  }

  const range = errors.absoluteRange;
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
        <fieldset className="flex flex-col gap-3">
          <legend className="text-sm font-medium">Absolute daily hours rule</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" disabled={pending} {...form.register("absoluteRange.enabled")} />
            Enabled
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={!!range?.minHours}>
              <FieldLabel htmlFor="att-absMin">Minimum hours</FieldLabel>
              <Input id="att-absMin" type="number" step="any" disabled={pending} aria-invalid={!!range?.minHours}
                {...form.register("absoluteRange.minHours", { valueAsNumber: true })} />
              <FieldError errors={[range?.minHours]} />
            </Field>
            <Field data-invalid={!!range?.maxHours}>
              <FieldLabel htmlFor="att-absMax">Maximum hours</FieldLabel>
              <Input id="att-absMax" type="number" step="any" disabled={pending} aria-invalid={!!range?.maxHours}
                {...form.register("absoluteRange.maxHours", { valueAsNumber: true })} />
              <FieldError errors={[range?.maxHours]} />
            </Field>
          </div>
        </fieldset>
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

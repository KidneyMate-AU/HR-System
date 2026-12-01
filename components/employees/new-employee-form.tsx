"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { LinkDeliveryNotice } from "@/components/employees/link-delivery-notice";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { createEmployee } from "@/lib/employees/actions";
import { terms, ENGAGEMENT_TYPES } from "@/lib/terms";
import { newEmployeeSchema, type NewEmployeeInput } from "@/lib/employees/schema";

type Props = {
  departments: { id: string; name: string }[];
  action: typeof createEmployee;
};

const TEXT_FIELDS: {
  name: Exclude<keyof NewEmployeeInput, "departmentId" | "engagementType">;
  label: string;
  type?: string;
  description?: string;
  autoComplete?: string;
}[] = [
  {
    name: "fullName",
    label: "Full name",
    autoComplete: "off",
    description: "Their username is this name without spaces.",
  },
  { name: "email", label: "Email", type: "email", autoComplete: "off" },
  { name: "employeeCode", label: "Employee ID", autoComplete: "off", description: "For example EMP-042." },
  { name: "jobTitle", label: "Job title", autoComplete: "off" },
  { name: "startDate", label: "Start date", type: "date" },
];

const EMPTY: NewEmployeeInput = {
  fullName: "",
  email: "",
  employeeCode: "",
  jobTitle: "",
  departmentId: "",
  startDate: "",
  engagementType: "employee",
};

export function NewEmployeeForm({ departments, action }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [created, setCreated] = useState<{ id: string; name: string; link: string; reason?: "not_configured" | "failed" } | null>(null);
  const form = useForm<NewEmployeeInput>({
    resolver: zodResolver(newEmployeeSchema, undefined, { raw: true }),
    defaultValues: EMPTY,
  });
  const { errors } = form.formState;

  function onSubmit(data: NewEmployeeInput) {
    const fd = new FormData();
    for (const [key, value] of Object.entries(data)) fd.set(key, value ?? "");
    startTransition(async () => {
      const result = await action(null, fd);
      if (result.ok && result.employeeId && result.delivery) {
        if (result.delivery.emailed) {
          toast.success("Employee created. The activation email is on its way.");
          router.push(`/employees/${result.employeeId}`);
        } else {
          toast.success(result.delivery.reason === "failed" ? "Employee created, but the email couldn't be sent" : "Employee created");
          setCreated({ id: result.employeeId, name: data.fullName.trim(), link: result.delivery.link, reason: result.delivery.reason });
        }
        return;
      }
      if (!result.ok) {
        for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
          if (name in EMPTY) form.setError(name as keyof NewEmployeeInput, { message });
        }
        toast.error(result.error);
        return;
      }
      toast.error("Something went wrong. Please try again.");
    });
  }

  if (created) {
    return (
      <div className="flex max-w-2xl flex-col gap-4">
        <p className="text-sm">
          <span className="font-medium">{created.name}</span> has been added and invited. Send them their
          activation link. It works once and expires in 72 hours.
        </p>
        <LinkDeliveryNotice link={created.link} reason={created.reason} />
        <div>
          <Link href={`/employees/${created.id}`} className={buttonVariants()}>
            Open profile
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="max-w-2xl">
      <FieldGroup>
        <Field data-invalid={!!errors.engagementType}>
          <FieldLabel htmlFor="new-engagementType">Type</FieldLabel>
          <Controller
            control={form.control}
            name="engagementType"
            render={({ field }) => (
              <Select value={field.value ?? "employee"} onValueChange={(v) => v && field.onChange(v)} disabled={pending}>
                <SelectTrigger id="new-engagementType" className="w-full">
                  <SelectValue>{(v: "employee" | "contractor") => terms(v).person}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {ENGAGEMENT_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {terms(t).person}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <FieldError errors={[errors.engagementType]} />
        </Field>
        {TEXT_FIELDS.map(({ name, label, type, description, autoComplete }) => (
          <Field key={name} data-invalid={!!errors[name]}>
            <FieldLabel htmlFor={`new-${name}`}>{label}</FieldLabel>
            <Input
              id={`new-${name}`}
              type={type}
              autoComplete={autoComplete}
              disabled={pending}
              aria-invalid={!!errors[name]}
              {...form.register(name)}
            />
            {description ? <FieldDescription>{description}</FieldDescription> : null}
            <FieldError errors={[errors[name]]} />
          </Field>
        ))}
        <Field data-invalid={!!errors.departmentId}>
          <FieldLabel htmlFor="new-departmentId">Department</FieldLabel>
          <Controller
            control={form.control}
            name="departmentId"
            render={({ field }) => (
              <Select
                value={field.value || null}
                onValueChange={(v) => v && field.onChange(v)}
                disabled={pending}
              >
                <SelectTrigger id="new-departmentId" className="w-full" aria-invalid={!!errors.departmentId}>
                  <SelectValue placeholder="Choose a department">
                    {(v: string | null) => departments.find((d) => d.id === v)?.name ?? "Choose a department"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {departments.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <FieldError errors={[errors.departmentId]} />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Creating…" : "Create person"}
          </Button>
          <Link href="/employees" className={buttonVariants({ variant: "outline" })}>
            Cancel
          </Link>
        </div>
      </FieldGroup>
    </form>
  );
}

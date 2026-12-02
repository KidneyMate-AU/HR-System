"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { changeEmployeeEmail } from "@/lib/employees/account-actions";

/** Admin form to change a staff member's sign-in email. */
export function ChangeEmailForm({
  employeeId,
  email,
  action,
}: {
  employeeId: string;
  email: string | null;
  action: typeof changeEmployeeEmail;
}) {
  const [value, setValue] = useState(email ?? "");
  const [pending, startTransition] = useTransition();
  const unchanged = value.trim().toLowerCase() === (email ?? "").toLowerCase();

  return (
    <form
      className="flex max-w-md flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const res = await action(employeeId, value);
          if (res.ok) toast.success("Email updated");
          else toast.error(res.error);
        });
      }}
    >
      <Field>
        <FieldLabel htmlFor="staff-email">Email</FieldLabel>
        <div className="flex gap-2">
          <Input id="staff-email" type="email" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} required />
          <Button type="submit" variant="outline" disabled={pending || unchanged}>
            Save
          </Button>
        </div>
        <FieldDescription>Used for sign-in links and notifications. Their username and password don&apos;t change.</FieldDescription>
      </Field>
    </form>
  );
}

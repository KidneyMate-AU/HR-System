"use client";

import { useState } from "react";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/auth/submit-button";
import { useRedirectingAction } from "@/components/auth/use-redirect";
import type { ActionResult } from "@/lib/auth/actions";

type LoginFormProps = {
  variant: "staff" | "admin";
  action: (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;
  notice?: string;
};

export function LoginForm({ variant, action, notice }: LoginFormProps) {
  const [state, formAction, pending] = useRedirectingAction(action);
  // Controlled so the identifier survives the form reset after a failed attempt.
  const [identifier, setIdentifier] = useState("");

  const isAdmin = variant === "admin";
  const idName = isAdmin ? "email" : "username";
  const fieldErrors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const formError = state && !state.ok && Object.keys(fieldErrors).length === 0 ? state.error : null;

  return (
    <form action={formAction} noValidate className="flex flex-col gap-5">
      {notice && !state ? (
        <p role="status" className="rounded-md border bg-muted px-3 py-2 text-sm text-foreground">
          {notice}
        </p>
      ) : null}
      {formError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <FieldGroup className="gap-4">
        <Field data-invalid={fieldErrors[idName] ? true : undefined}>
          <FieldLabel htmlFor={idName}>{isAdmin ? "Email" : "Username"}</FieldLabel>
          <Input
            id={idName}
            name={idName}
            type={isAdmin ? "email" : "text"}
            autoComplete={isAdmin ? "email" : "username"}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            autoFocus
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            aria-invalid={fieldErrors[idName] ? true : undefined}
            aria-describedby={fieldErrors[idName] ? `${idName}-error` : undefined}
          />
          <FieldError id={`${idName}-error`}>{fieldErrors[idName]}</FieldError>
        </Field>
        <Field data-invalid={fieldErrors.password ? true : undefined}>
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            aria-invalid={fieldErrors.password ? true : undefined}
            aria-describedby={fieldErrors.password ? "password-error" : undefined}
          />
          <FieldError id="password-error">{fieldErrors.password}</FieldError>
        </Field>
      </FieldGroup>

      <SubmitButton pending={pending}>{pending ? "Signing in…" : "Sign in"}</SubmitButton>
    </form>
  );
}

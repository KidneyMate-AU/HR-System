"use client";

import { useState } from "react";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/auth/submit-button";
import { useRedirectingAction } from "@/components/auth/use-redirect";
import type { ActionResult } from "@/lib/auth/actions";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password-policy";

type SetPasswordFormProps = {
  action: (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;
  /** The raw link token, posted back so the server can verify it again. */
  token: string;
  /** Activation asks for the username as a second check; a reset doesn't. */
  withUsername: boolean;
  submitLabel: string;
  pendingLabel: string;
  /** Errors after which the link is spent: show the message alone, with no form. */
  finalErrors: readonly string[];
};

export function SetPasswordForm({
  action,
  token,
  withUsername,
  submitLabel,
  pendingLabel,
  finalErrors,
}: SetPasswordFormProps) {
  const [state, formAction, pending] = useRedirectingAction(action);
  // Controlled so the username survives the form reset after a failed attempt.
  const [username, setUsername] = useState("");

  const fieldErrors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const formError = state && !state.ok && Object.keys(fieldErrors).length === 0 ? state.error : null;

  if (formError && finalErrors.includes(formError)) {
    return (
      <p role="alert" className="rounded-md border bg-muted px-3 py-2 text-sm text-foreground">
        {formError}
      </p>
    );
  }

  return (
    <form action={formAction} noValidate className="flex flex-col gap-5">
      <input type="hidden" name="token" value={token} />
      {formError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <FieldGroup className="gap-4">
        {withUsername ? (
          <Field data-invalid={fieldErrors.username ? true : undefined}>
            <FieldLabel htmlFor="username">Username</FieldLabel>
            <Input
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              aria-invalid={fieldErrors.username ? true : undefined}
              aria-describedby={fieldErrors.username ? "username-error" : undefined}
            />
            <FieldError id="username-error">{fieldErrors.username}</FieldError>
          </Field>
        ) : null}
        <Field data-invalid={fieldErrors.password ? true : undefined}>
          <FieldLabel htmlFor="password">New password</FieldLabel>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            autoFocus={!withUsername}
            aria-invalid={fieldErrors.password ? true : undefined}
            aria-describedby={fieldErrors.password ? "password-hint password-error" : "password-hint"}
          />
          <FieldDescription id="password-hint">
            At least {PASSWORD_MIN_LENGTH} characters. Don&apos;t include your username.
          </FieldDescription>
          <FieldError id="password-error">{fieldErrors.password}</FieldError>
        </Field>
        <Field data-invalid={fieldErrors.confirmPassword ? true : undefined}>
          <FieldLabel htmlFor="confirmPassword">Confirm password</FieldLabel>
          <Input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
            aria-invalid={fieldErrors.confirmPassword ? true : undefined}
            aria-describedby={fieldErrors.confirmPassword ? "confirmPassword-error" : undefined}
          />
          <FieldError id="confirmPassword-error">{fieldErrors.confirmPassword}</FieldError>
        </Field>
      </FieldGroup>

      <SubmitButton pending={pending}>{pending ? pendingLabel : submitLabel}</SubmitButton>
    </form>
  );
}

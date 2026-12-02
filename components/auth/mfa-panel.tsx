"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { SubmitButton } from "@/components/auth/submit-button";
import { navigateTo, useRedirectingAction } from "@/components/auth/use-redirect";
import { getMfaState, verifyMfa, type MfaState } from "@/lib/auth/mfa-actions";

/** Loads the state once; an infrastructure failure (returned or thrown) offers a retry. */
function loadMfaState(onState: (state: MfaState) => void, onFail: () => void) {
  getMfaState().then((result) => {
    if (result.kind === "redirect") navigateTo(result.redirectTo);
    else if (result.kind === "error") onFail();
    else onState(result);
  }, onFail);
}

/**
 * `initial` is the challenge state when the server already knows of a verified factor,
 * or null when this admin still has to enrol; enrolment then starts once per mount.
 */
export function MfaPanel({ initial }: { initial: MfaState | null }) {
  const [state, setState] = useState<MfaState | null>(initial);
  const [loadFailed, setLoadFailed] = useState(false);
  const started = useRef(initial !== null);

  const fail = () => setLoadFailed(true);
  const retry = () => {
    setLoadFailed(false);
    loadMfaState(setState, fail);
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    loadMfaState(setState, () => setLoadFailed(true));
  }, []);

  if (loadFailed) {
    return (
      <div className="flex flex-col gap-3">
        <p role="alert" className="text-sm text-destructive">
          Two-step verification couldn&apos;t be set up. Please try again.
        </p>
        <Button variant="outline" onClick={retry}>
          Try again
        </Button>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-live="polite">
        <span className="sr-only">Preparing your setup key…</span>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="mx-auto size-44" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  }

  return <MfaForm state={state} />;
}

function MfaForm({ state }: { state: MfaState }) {
  const [result, formAction, pending] = useRedirectingAction(verifyMfa);
  const error = result && !result.ok ? result.error : null;

  return (
    <div className="flex flex-col gap-5">
      {state.kind === "enroll" ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            Scan the QR code with your authenticator app, or enter the setup key, then type the
            6-digit code it shows.
          </p>
          <div className="flex justify-center">
            {/* Supabase returns an SVG data URL; next/image adds nothing here. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={state.qrCode}
              alt="QR code for adding this account to an authenticator app"
              width={176}
              height={176}
              className="size-44 rounded-md border bg-white p-2"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Setup key</span>
            <code className="rounded-md border bg-muted px-2.5 py-1.5 font-mono text-xs break-all select-all">
              {state.secret}
            </code>
          </div>
        </div>
      ) : null}

      <form action={formAction} className="flex flex-col gap-4">
        <input type="hidden" name="factorId" value={state.factorId} />
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor="code">Authentication code</FieldLabel>
          <Input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            autoFocus={state.kind === "challenge"}
            placeholder="123456"
            className="font-mono tracking-[0.3em]"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "code-error" : undefined}
          />
          <FieldError id="code-error">{error}</FieldError>
        </Field>
        <SubmitButton pending={pending}>{pending ? "Verifying…" : "Verify"}</SubmitButton>
      </form>
    </div>
  );
}

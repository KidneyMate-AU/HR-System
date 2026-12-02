"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ApproveOnboardingButton } from "@/components/employees/approve-onboarding-button";
import { LinkDeliveryNotice } from "@/components/employees/link-delivery-notice";
import { StatusBadge } from "@/components/employees/status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { AccountStatus } from "@/lib/auth/guards";
import type { resendActivation, sendPasswordReset, setAccountStatus } from "@/lib/employees/account-actions";
import { STATUS_LABELS } from "@/lib/employees/labels";

type StatusChange = Parameters<typeof setAccountStatus>[1];

type Props = {
  employeeId: string;
  name: string;
  status: AccountStatus;
  statusBeforeSuspension: AccountStatus | null;
  onboardingSubmitted: boolean;
  discordLinked: boolean;
  setStatusAction: typeof setAccountStatus;
  removeDiscordAction: (employeeId: string) => Promise<{ ok: boolean; error?: string }>;
  resendActivationAction: typeof resendActivation;
  sendPasswordResetAction: typeof sendPasswordReset;
};

const STATUS_SUCCESS: Record<StatusChange, string> = {
  suspended: "Account suspended",
  archived: "Account archived",
  restore: "Account restored",
  active: "Onboarding approved",
};

export function AccountPanel({
  employeeId,
  name,
  status,
  statusBeforeSuspension,
  onboardingSubmitted,
  discordLinked,
  setStatusAction,
  removeDiscordAction,
  resendActivationAction,
  sendPasswordResetAction,
}: Props) {
  const [pending, startTransition] = useTransition();
  const [link, setLink] = useState<{ link: string; reason?: "not_configured" | "failed" } | null>(null);
  // The kind outlives `open` so the dialog's text doesn't change while it closes.
  const [dialog, setDialog] = useState<{ open: boolean; kind: "suspended" | "archived" }>({
    open: false,
    kind: "suspended",
  });
  const confirm = (kind: "suspended" | "archived") => setDialog({ open: true, kind });

  function changeStatus(next: StatusChange) {
    startTransition(async () => {
      const result = await setStatusAction(employeeId, next);
      if (result.ok) {
        toast.success(STATUS_SUCCESS[next]);
        setLink(null);
      } else {
        toast.error(result.error);
      }
    });
  }

  function sendLink(kind: "activation" | "reset") {
    startTransition(async () => {
      const result =
        kind === "activation" ? await resendActivationAction(employeeId) : await sendPasswordResetAction(employeeId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const what = kind === "activation" ? "activation link" : "password reset link";
      if (result.delivery && !result.delivery.emailed) {
        setLink({ link: result.delivery.link, reason: result.delivery.reason });
        toast.success(`New ${what} created`);
      } else {
        setLink(null);
        toast.success(`The ${what} has been emailed`);
      }
    });
  }

  const canSuspend = status === "active" || status === "onboarding";
  const canRestore = status === "suspended";
  const canArchive = status !== "archived";
  const canApprove = status === "onboarding" && onboardingSubmitted;
  const restoreTo =
    statusBeforeSuspension === "active" || statusBeforeSuspension === "onboarding" ? statusBeforeSuspension : null;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <dl className="grid grid-cols-[max-content_1fr] items-center gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Status</dt>
        <dd>
          <StatusBadge status={status} />
        </dd>
        <dt className="text-muted-foreground">Discord</dt>
        <dd className="flex items-center gap-3">
          {discordLinked ? "Linked" : "Not linked"}
          {discordLinked ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const result = await removeDiscordAction(employeeId);
                  if (result.ok) toast.success("Discord link removed");
                  else toast.error(result.error ?? "Could not remove the Discord link.");
                })
              }
            >
              Remove Discord link
            </Button>
          ) : null}
        </dd>
      </dl>

      {status === "invited" || status === "onboarding" || status === "active" ? (
        <section aria-labelledby="account-links" className="flex flex-col gap-2">
          <h2 id="account-links" className="text-sm font-medium">
            Sign-in links
          </h2>
          {status === "invited" ? (
            <>
              <p className="text-sm text-muted-foreground">
                A new activation link replaces any earlier one. It works once and expires in 72 hours.
              </p>
              <div>
                <Button type="button" variant="outline" disabled={pending} onClick={() => sendLink("activation")}>
                  Resend activation link
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                A password reset link works once and expires in 1 hour.
              </p>
              <div>
                <Button type="button" variant="outline" disabled={pending} onClick={() => sendLink("reset")}>
                  Send password reset link
                </Button>
              </div>
            </>
          )}
          {link ? <LinkDeliveryNotice link={link.link} reason={link.reason} /> : null}
        </section>
      ) : null}

      <section aria-labelledby="account-status" className="flex flex-col gap-2">
        <h2 id="account-status" className="text-sm font-medium">
          Account status
        </h2>
        {status === "archived" ? (
          <p className="text-sm text-muted-foreground">
            This account is archived. Archived accounts can&apos;t be restored. Their records are kept.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {canApprove ? (
              <ApproveOnboardingButton employeeId={employeeId} setStatusAction={setStatusAction} disabled={pending} />
            ) : null}
            {canRestore ? (
              <Button type="button" disabled={pending} onClick={() => changeStatus("restore")}>
                {restoreTo ? `Restore to ${STATUS_LABELS[restoreTo]}` : "Restore"}
              </Button>
            ) : null}
            {canSuspend ? (
              <Button type="button" variant="outline" disabled={pending} onClick={() => confirm("suspended")}>
                Suspend
              </Button>
            ) : null}
            {canArchive ? (
              <Button type="button" variant="outline" disabled={pending} onClick={() => confirm("archived")}>
                Archive
              </Button>
            ) : null}
          </div>
        )}
      </section>

      <AlertDialog open={dialog.open} onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{dialog.kind === "archived" ? "Archive account" : "Suspend account"}</AlertDialogTitle>
            <AlertDialogDescription>
              {dialog.kind === "archived"
                ? `Archive ${name}? This can't be undone. Their records are kept.`
                : `Suspend ${name}? They'll be signed out everywhere and can't sign in until restored. Any unused activation or reset link stops working.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setDialog((d) => ({ ...d, open: false }));
                changeStatus(dialog.kind);
              }}
            >
              {dialog.kind === "archived" ? "Archive" : "Suspend"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

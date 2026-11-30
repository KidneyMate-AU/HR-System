"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ApproveOnboardingButton } from "@/components/employees/approve-onboarding-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { setAccountStatus } from "@/lib/employees/account-actions";
import type { requestOnboardingCorrections } from "@/lib/onboarding/actions";
import { COUNTRY_OPTIONS, type OnboardingValues } from "@/lib/onboarding/schema";

type Props = {
  employeeId: string;
  name: string;
  /** Formatted submission time, or null when the employee hasn't submitted. */
  submittedOn: string | null;
  correctionNote: string | null;
  details: OnboardingValues;
  setStatusAction: typeof setAccountStatus;
  requestCorrectionsAction: typeof requestOnboardingCorrections;
  /** The employee's documents. */
  children: React.ReactNode;
};

const ROWS: { name: keyof OnboardingValues; label: string }[] = [
  { name: "preferredName", label: "Preferred name" },
  { name: "phone", label: "Phone" },
  { name: "dateOfBirth", label: "Date of birth" },
  { name: "addressLine1", label: "Address line 1" },
  { name: "addressLine2", label: "Address line 2" },
  { name: "city", label: "City or suburb" },
  { name: "stateRegion", label: "State or region" },
  { name: "postcode", label: "Postcode" },
  { name: "country", label: "Country" },
  { name: "linkedinUrl", label: "LinkedIn" },
  { name: "portfolioUrl", label: "Portfolio" },
];

export function OnboardingReview({
  employeeId,
  name,
  submittedOn,
  correctionNote,
  details,
  setStatusAction,
  requestCorrectionsAction,
  children,
}: Props) {
  const submitted = submittedOn !== null;
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        {submitted
          ? `${name} submitted their onboarding on ${submittedOn}.`
          : correctionNote
            ? `${name} was asked to make changes and hasn't resubmitted yet.`
            : `${name} hasn't submitted their onboarding yet.`}
      </p>
      {!submitted && correctionNote ? (
        <div className="rounded-lg border px-3 py-2 text-sm">
          <p className="text-xs text-muted-foreground">Your note to the employee</p>
          <p className="whitespace-pre-wrap break-words">{correctionNote}</p>
        </div>
      ) : null}

      <section aria-labelledby="onb-details" className="flex flex-col gap-2">
        <h2 id="onb-details" className="text-sm font-medium">
          {submitted ? "Submitted details" : "Details so far"}
        </h2>
        <dl className="grid grid-cols-1 gap-3 rounded-lg border p-3 text-sm sm:grid-cols-2">
          {ROWS.map(({ name: key, label }) => (
            <div key={key}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="break-words font-medium">
                {(key === "country"
                  ? (COUNTRY_OPTIONS.find((c) => c.code === details.country)?.name ?? details.country)
                  : details[key]) || "—"}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="onb-docs" className="flex flex-col gap-2">
        <h2 id="onb-docs" className="text-sm font-medium">
          Documents
        </h2>
        {children}
      </section>

      <div className="flex flex-wrap gap-2">
        {submitted ? (
          <>
            <ApproveOnboardingButton employeeId={employeeId} setStatusAction={setStatusAction} />
            <CorrectionsDialog employeeId={employeeId} action={requestCorrectionsAction} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">You can approve or request corrections once it is submitted.</p>
        )}
      </div>
    </div>
  );
}

function CorrectionsDialog({
  employeeId,
  action,
}: {
  employeeId: string;
  action: typeof requestOnboardingCorrections;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = note.trim();
    if (trimmed.length < 5 || trimmed.length > 1000) {
      setError("Enter a note of 5 to 1000 characters.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await action(employeeId, trimmed);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success("Corrections requested");
      setOpen(false);
      setNote("");
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <DialogTrigger render={<Button variant="outline" />}>Request corrections</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>Request corrections</DialogTitle>
            <DialogDescription>
              The employee sees your note and can update their details and documents, then submit again.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="corrections-note">Note to the employee</Label>
            <textarea
              id="corrections-note"
              value={note}
              maxLength={1000}
              rows={5}
              disabled={pending}
              aria-invalid={!!error}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Sending…" : "Send request"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { Button } from "@/components/ui/button";
import type { DocumentRow } from "@/lib/documents/queries";
import { COUNTRY_OPTIONS, type OnboardingValues } from "@/lib/onboarding/schema";

type Props = {
  values: OnboardingValues;
  documents: DocumentRow[];
  submitting: boolean;
  error: string | null;
  onBack: () => void;
  onSubmit: () => void;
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

export function ReviewStep({ values, documents, submitting, error, onBack, onSubmit }: Props) {
  const display = (name: keyof OnboardingValues) =>
    name === "country"
      ? (COUNTRY_OPTIONS.find((c) => c.code === values.country)?.name ?? values.country)
      : values[name];

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        Check your details. After you submit, an administrator will review them.
      </p>
      <dl className="grid grid-cols-1 gap-3 rounded-lg border bg-card p-3 text-sm sm:grid-cols-2">
        {ROWS.map(({ name, label }) => (
          <div key={name}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="break-words font-medium">{display(name).trim() || "—"}</dd>
          </div>
        ))}
        <div className="sm:col-span-2">
          <dt className="text-xs text-muted-foreground">Documents</dt>
          <dd className="font-medium">
            {documents.length === 0 ? "—" : documents.map((d) => d.title).join(", ")}
          </dd>
        </div>
      </dl>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="button" variant="outline" disabled={submitting} onClick={onBack}>
          Back
        </Button>
        <Button type="button" disabled={submitting} onClick={onSubmit}>
          {submitting ? "Submitting…" : "Submit for review"}
        </Button>
      </div>
    </div>
  );
}

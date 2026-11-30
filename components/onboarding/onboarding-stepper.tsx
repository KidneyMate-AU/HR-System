"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DocumentsStep, hasResume } from "@/components/onboarding/documents-step";
import { PersonalStep } from "@/components/onboarding/personal-step";
import { ReviewStep } from "@/components/onboarding/review-step";
import type { DocumentRow } from "@/lib/documents/queries";
import { saveOnboardingDraft, submitOnboarding } from "@/lib/onboarding/actions";
import { onboardingPersonalSchema, type OnboardingValues } from "@/lib/onboarding/schema";
import { fieldErrorsOf } from "@/lib/validation";
import { cn } from "@/lib/utils";

type Props = {
  employeeId: string;
  initialValues: OnboardingValues;
  correctionNote: string | null;
  documents: DocumentRow[];
  displayTz: string;
};

type Errors = Partial<Record<keyof OnboardingValues, string>>;
type SaveState = "idle" | "saving" | "saved" | "failed";

const STEPS = ["Personal details", "Documents", "Review & submit"] as const;
const AUTOSAVE_MS = 20_000;

export function OnboardingStepper({ employeeId, initialValues, correctionNote, documents, displayTz }: Props) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<Errors>({});
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const valuesRef = useRef(values);
  const dirty = useRef(false);
  const inFlight = useRef<Promise<boolean> | null>(null);

  const save = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) await inFlight.current;
    if (!dirty.current) return true;
    const sent = valuesRef.current;
    dirty.current = false;
    setSaveState("saving");
    const run = saveOnboardingDraft(sent).then((res) => {
      if (!res.ok) dirty.current = true;
      setSaveState(res.ok ? "saved" : "failed");
      return res.ok;
    });
    inFlight.current = run;
    try {
      return await run;
    } catch {
      dirty.current = true;
      setSaveState("failed");
      return false;
    } finally {
      inFlight.current = null;
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => void save(), AUTOSAVE_MS);
    return () => clearInterval(timer);
  }, [save]);

  function change(name: keyof OnboardingValues, value: string) {
    const next = { ...valuesRef.current, [name]: value };
    valuesRef.current = next;
    dirty.current = true;
    setValues(next);
    setSaveState("idle");
    if (errors[name]) setErrors((e) => ({ ...e, [name]: undefined }));
  }

  function go(next: number) {
    setStep(next);
    setSubmitError(null);
    void save();
  }

  function nextFromPersonal() {
    const parsed = onboardingPersonalSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrorsOf(parsed.error) as Errors);
      return;
    }
    setErrors({});
    go(1);
  }

  async function submit() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      if (!(await save())) {
        setSubmitError("Couldn't save your details. Please try again.");
        return;
      }
      if (!hasResume(documents)) {
        setSubmitError("Complete the required fields and upload your resume before submitting.");
        return;
      }
      const res = await submitOnboarding();
      if (!res.ok) {
        if (res.fieldErrors) {
          setErrors(res.fieldErrors as Errors);
          setStep(0);
        }
        setSubmitError(res.error);
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setSubmitError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight">Welcome — let&apos;s get you set up</h1>
        <p className="text-sm text-muted-foreground">Fields marked * are required. Your progress is saved as you go.</p>
      </div>

      {correctionNote ? (
        <div role="alert" className="rounded-lg border border-destructive/30 px-3 py-2 text-sm">
          <p className="font-medium text-destructive">Your administrator asked for changes</p>
          <p className="mt-1 whitespace-pre-wrap break-words">{correctionNote}</p>
        </div>
      ) : null}

      <nav aria-label="Onboarding steps">
        <ol className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {STEPS.map((label, i) => (
            <li
              key={label}
              aria-current={i === step ? "step" : undefined}
              className={cn(i === step ? "font-semibold" : "text-muted-foreground")}
            >
              {i + 1}. {label}
            </li>
          ))}
        </ol>
      </nav>

      <div className="rounded-lg border bg-card p-4 text-card-foreground">
        <h2 className="mb-4 text-base font-semibold">{STEPS[step]}</h2>
        {step === 0 ? (
          <PersonalStep values={values} errors={errors} onChange={change} onNext={nextFromPersonal} />
        ) : step === 1 ? (
          <DocumentsStep
            employeeId={employeeId}
            documents={documents}
            displayTz={displayTz}
            onBack={() => go(0)}
            onNext={() => go(2)}
          />
        ) : (
          <ReviewStep
            values={values}
            documents={documents}
            submitting={submitting}
            error={submitError}
            onBack={() => go(1)}
            onSubmit={submit}
          />
        )}
      </div>

      <p aria-live="polite" className="text-xs text-muted-foreground">
        {saveState === "saving"
          ? "Saving…"
          : saveState === "saved"
            ? "Progress saved"
            : saveState === "failed"
              ? "Couldn't save your progress. We'll try again."
              : " "}
      </p>
    </div>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OnboardingStepper } from "@/components/onboarding/onboarding-stepper";
import { requireEmployee } from "@/lib/auth/guards";
import { listDocuments } from "@/lib/documents/queries";
import { getMyOnboardingState } from "@/lib/onboarding/queries";
import { fromDraft } from "@/lib/onboarding/schema";

export const metadata: Metadata = { title: "Onboarding" };

export default async function OnboardingPage() {
  const user = await requireEmployee();
  const state = await getMyOnboardingState(user.id);
  if (state.submittedAt) redirect("/");
  const documents = (await listDocuments(user.id)).filter((d) => d.type === "resume" || d.type === "other");

  return (
    <OnboardingStepper
      employeeId={user.id}
      initialValues={fromDraft(state.draft)}
      correctionNote={state.correctionNote}
      documents={documents}
      displayTz={user.displayTz}
    />
  );
}

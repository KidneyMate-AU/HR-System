import { redirect } from "next/navigation";
import { StaffShell } from "@/components/shell/staff-shell";
import { requireEmployee } from "@/lib/auth/guards";
import { getBranding } from "@/lib/branding";
import { getMyOnboardingState } from "@/lib/onboarding/queries";

export default async function StaffAppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireEmployee();
  // Until the onboarding is submitted, the stepper is the only place to go. After submitting,
  // Home and Profile stay available while the admin reviews.
  if (user.status === "onboarding" && !(await getMyOnboardingState(user.id)).submittedAt) {
    redirect("/onboarding");
  }
  const { orgName } = await getBranding();

  return (
    <StaffShell orgName={orgName} user={{ name: user.fullName, email: user.email }}>
      {children}
    </StaffShell>
  );
}

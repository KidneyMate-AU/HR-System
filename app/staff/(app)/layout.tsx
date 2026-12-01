import { redirect } from "next/navigation";
import { StaffShell } from "@/components/shell/staff-shell";
import { requireEmployee } from "@/lib/auth/guards";
import { getBranding } from "@/lib/branding";
import { createServerSupabase } from "@/lib/supabase/server";
import { getMyOnboardingState } from "@/lib/onboarding/queries";

export default async function StaffAppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireEmployee();
  // Until the onboarding is submitted, the stepper is the only place to go. After submitting,
  // Home and Profile stay available while the admin reviews.
  if (user.status === "onboarding" && !(await getMyOnboardingState(user.id)).submittedAt) {
    redirect("/onboarding");
  }
  const { orgName } = await getBranding();
  const { data: emp } = await (await createServerSupabase()).from("employees").select("engagement_type").eq("id", user.id).maybeSingle();

  return (
    <StaffShell orgName={orgName} engagementType={emp?.engagement_type ?? "employee"} user={{ name: user.fullName, email: user.email }}>
      {children}
    </StaffShell>
  );
}

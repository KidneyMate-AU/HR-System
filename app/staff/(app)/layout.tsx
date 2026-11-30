import { StaffShell } from "@/components/shell/staff-shell";
import { requireEmployee } from "@/lib/auth/guards";
import { getBranding } from "@/lib/branding";

export default async function StaffAppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireEmployee();
  const { orgName } = await getBranding();

  return (
    <StaffShell orgName={orgName} user={{ name: user.fullName, email: user.email }}>
      {children}
    </StaffShell>
  );
}

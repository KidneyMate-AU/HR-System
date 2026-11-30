import { cookies } from "next/headers";
import { AdminShell } from "@/components/shell/admin-shell";
import { requireAdmin } from "@/lib/auth/guards";
import { getBranding } from "@/lib/branding";

export default async function AdminAppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  const [{ orgName, logoPath }, cookieStore] = await Promise.all([getBranding(), cookies()]);
  const defaultSidebarOpen = cookieStore.get("sidebar_state")?.value !== "false";

  return (
    <AdminShell
      orgName={orgName}
      logoPath={logoPath}
      user={{ name: user.fullName, email: user.email, displayTz: user.displayTz }}
      defaultSidebarOpen={defaultSidebarOpen}
    >
      {children}
    </AdminShell>
  );
}

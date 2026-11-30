import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/shell/sign-out-button";
import { requireEmployee } from "@/lib/auth/guards";
import { getBranding } from "@/lib/branding";

export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const user = await requireEmployee();
  if (user.status !== "onboarding") redirect("/");
  const { orgName } = await getBranding();

  return (
    <div className="flex min-h-svh flex-1 flex-col bg-muted/40">
      <header className="flex h-12 items-center justify-between border-b bg-background px-4">
        <span className="truncate text-sm font-semibold">{orgName}</span>
        <SignOutButton />
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}

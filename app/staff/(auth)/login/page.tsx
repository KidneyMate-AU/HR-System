import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { noticeForReason } from "@/components/auth/auth-layout";
import { Button } from "@/components/ui/button";
import { signInStaff } from "@/lib/auth/actions";
import { signInWithDiscord } from "@/lib/discord/actions";
import { DISCORD_DENIED_MESSAGE } from "@/lib/discord/identity";
import { getCurrentAppUser } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "Sign in" };

export default async function StaffLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Already signed in as staff: skip the form. Anyone else (including a user with no
  // allowed app row) sees it, so this cannot loop with the guards.
  const user = await getCurrentAppUser();
  if (user && user.role === "employee" && (user.status === "active" || user.status === "onboarding")) {
    redirect("/");
  }

  const { reason, error } = await searchParams;
  const notice = error === "discord" ? DISCORD_DENIED_MESSAGE : noticeForReason(reason);

  return (
    <>
      <h1 className="mb-5 text-lg">Sign in</h1>
      <LoginForm variant="staff" action={signInStaff} notice={notice} />
      {process.env.NEXT_PUBLIC_DISCORD_LOGIN_ENABLED === "true" ? (
        <form action={signInWithDiscord} className="mt-3">
          <Button type="submit" variant="outline" size="lg" className="w-full">
            Sign in with Discord
          </Button>
        </form>
      ) : null}
    </>
  );
}

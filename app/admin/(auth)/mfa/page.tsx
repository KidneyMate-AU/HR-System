import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MfaPanel } from "@/components/auth/mfa-panel";
import { signOut } from "@/lib/auth/actions";
import { getCurrentAppUser } from "@/lib/auth/guards";
import type { MfaState } from "@/lib/auth/mfa-actions";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Two-step verification" };

export default async function MfaPage() {
  const user = await getCurrentAppUser();
  if (!user || user.role !== "admin" || user.status !== "active") redirect("/login");

  const supabase = await createServerSupabase();
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel === "aal2") redirect("/");

  // Read-only here: enrolment (which mints a new secret) starts in the client panel.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const verified = factors?.totp[0];
  const initial: MfaState | null = verified ? { kind: "challenge", factorId: verified.id } : null;

  return (
    <>
      <h1 className="mb-5 text-lg">
        {initial ? "Two-step verification" : "Set up two-step verification"}
      </h1>
      <MfaPanel initial={initial} />
      <form action={signOut} className="mt-4 flex justify-center">
        <Button type="submit" variant="link" size="sm" className="text-muted-foreground">
          Sign in with a different account
        </Button>
      </form>
    </>
  );
}

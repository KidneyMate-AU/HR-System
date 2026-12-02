"use client";

import { useTransition } from "react";
import { LogOutIcon } from "lucide-react";
import { navigateTo } from "@/components/auth/use-redirect";
import { signOut } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await signOut();
          if (res.ok && res.redirectTo) navigateTo(res.redirectTo);
        })
      }
    >
      <LogOutIcon aria-hidden />
      {pending ? "Signing out…" : "Sign out"}
    </Button>
  );
}

/** Link-style "sign out" on the MFA page, so an admin can switch accounts. */
export function SwitchAccountButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="link"
      size="sm"
      disabled={pending}
      className="text-muted-foreground"
      onClick={() =>
        startTransition(async () => {
          const res = await signOut();
          if (res.ok && res.redirectTo) navigateTo(res.redirectTo);
        })
      }
    >
      Sign in with a different account
    </Button>
  );
}

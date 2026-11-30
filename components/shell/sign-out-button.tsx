"use client";

import { useTransition } from "react";
import { LogOutIcon } from "lucide-react";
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
          await signOut();
        })
      }
    >
      <LogOutIcon aria-hidden />
      {pending ? "Signing out…" : "Sign out"}
    </Button>
  );
}

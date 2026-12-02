"use client";

import { useTransition } from "react";
import { navigateTo } from "@/components/auth/use-redirect";
import { Button } from "@/components/ui/button";
import { signInWithDiscord } from "@/lib/discord/actions";

export function DiscordSignInButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="lg"
      className="mt-3 w-full"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await signInWithDiscord();
          if (res.ok && res.redirectTo) navigateTo(res.redirectTo);
        })
      }
    >
      Sign in with Discord
    </Button>
  );
}

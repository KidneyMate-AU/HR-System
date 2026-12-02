"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { navigateTo } from "@/components/auth/use-redirect";
import type { ActionResult } from "@/lib/auth/actions";

type Props = {
  linked: boolean;
  enabled: boolean;
  connectAction: () => Promise<ActionResult>;
  disconnectAction: () => Promise<ActionResult>;
  notice?: string;
};

export function DiscordCard({ linked, enabled, connectAction, disconnectAction, notice }: Props) {
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-2 text-sm">
      {notice ? (
        <p role="status" className="rounded-md border bg-muted px-3 py-2">
          {notice}
        </p>
      ) : null}
      {!enabled && !linked ? (
        <p className="text-muted-foreground">Not configured.</p>
      ) : linked ? (
        <div className="flex items-center justify-between gap-3">
          <span>Connected. You can sign in with Discord and get a mention in notifications.</span>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const res = await disconnectAction();
                if (res.ok) toast.success("Discord disconnected");
                else toast.error(res.error);
              })
            }
          >
            Disconnect
          </Button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span className="text-muted-foreground">Not connected.</span>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const res = await connectAction();
                if (res.ok && res.redirectTo) navigateTo(res.redirectTo);
              })
            }
          >
            Connect Discord
          </Button>
        </div>
      )}
    </div>
  );
}

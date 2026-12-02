"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/auth/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DiscordChannelsCard, type DiscordCardProps } from "./discord-card";
import { GoogleDriveCard, type DriveCardProps } from "./google-drive-card";

type Props = {
  emailConfigured: boolean;
  sendTestAction: () => Promise<ActionResult>;
  drive: DriveCardProps;
  discord: DiscordCardProps;
};

export function IntegrationsTab({ emailConfigured, sendTestAction, drive, discord }: Props) {
  const [pending, startTransition] = useTransition();

  function sendTest() {
    startTransition(async () => {
      const res = await sendTestAction();
      if (res.ok) toast.success("Test email sent to your address");
      else toast.error(res.error);
    });
  }

  return (
    <ul className="max-w-2xl divide-y rounded-lg border">
      <li className="flex flex-wrap items-center gap-3 px-3 py-3 text-sm">
        <span className="font-medium">Resend</span>
        <span className="text-muted-foreground">Sends activation and offer emails</span>
        <span className="ml-auto flex items-center gap-2">
          <Badge variant={emailConfigured ? "secondary" : "outline"}>
            {emailConfigured ? "Configured" : "Awaiting configuration"}
          </Badge>
          {emailConfigured ? (
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={sendTest}>
              {pending ? "Sending…" : "Send test email"}
            </Button>
          ) : null}
        </span>
      </li>
      <GoogleDriveCard {...drive} />
      <DiscordChannelsCard {...discord} />
    </ul>
  );
}

"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/auth/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const CHANNELS = [
  { purpose: "tasks", label: "Tasks" },
  { purpose: "availability", label: "Availability" },
  { purpose: "attendance", label: "Attendance" },
  { purpose: "work_updates", label: "Work updates" },
] as const;

export type DiscordCardProps = {
  configured: string[];
  saveAction: (purpose: string, url: string) => Promise<ActionResult>;
  clearAction: (purpose: string) => Promise<ActionResult>;
  testAction: (purpose: string) => Promise<ActionResult>;
};

export function DiscordChannelsCard({ configured, saveAction, clearAction, testAction }: DiscordCardProps) {
  const [pending, start] = useTransition();
  const [values, setValues] = useState<Record<string, string>>({});

  function run(fn: () => Promise<ActionResult>, ok: string, after?: () => void) {
    start(async () => {
      const res = await fn();
      if (res.ok) {
        toast.success(ok);
        after?.();
      } else toast.error(res.error);
    });
  }
  const clearField = (p: string) => setValues((v) => ({ ...v, [p]: "" }));

  return (
    <li className="flex flex-col gap-3 px-3 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium">Discord</span>
        <span className="text-muted-foreground">Short alerts to channels, with a link back here</span>
        <span className="ml-auto">
          <Badge variant={configured.length ? "secondary" : "outline"}>{configured.length ? "Configured" : "Not configured"}</Badge>
        </span>
      </div>
      {CHANNELS.map(({ purpose, label }) => {
        const saved = configured.includes(purpose);
        const value = values[purpose] ?? "";
        return (
          <div key={purpose} className="flex flex-wrap items-center gap-2">
            <label htmlFor={`discord-${purpose}`} className="w-28 shrink-0">
              {label}
            </label>
            <Input
              id={`discord-${purpose}`}
              type="password"
              autoComplete="off"
              className="min-w-0 flex-1"
              placeholder={saved ? "Saved" : "https://discord.com/api/webhooks/…"}
              value={value}
              onChange={(e) => setValues((v) => ({ ...v, [purpose]: e.target.value }))}
            />
            <Button type="button" size="sm" variant="outline" disabled={pending || !value.trim()} onClick={() => run(() => saveAction(purpose, value), `${label} webhook saved`, () => clearField(purpose))}>
              Save
            </Button>
            {saved ? (
              <>
                <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => testAction(purpose), "Test message sent")}>
                  Send test
                </Button>
                <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => clearAction(purpose), `${label} webhook cleared`)}>
                  Clear
                </Button>
              </>
            ) : null}
          </div>
        );
      })}
    </li>
  );
}

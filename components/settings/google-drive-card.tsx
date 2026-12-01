"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { saveDriveFolder, testDriveConnection } from "@/lib/drive/actions";
import { pickDriveFolder } from "./drive-picker";
import { RestrictedFolders } from "./restricted-folders";

export type DriveCardProps = {
  configured: boolean;
  connected: boolean;
  folderId: string;
  restricted?: Record<string, { folderId: string; verifiedAt: string }>;
  notice?: string;
};

export function GoogleDriveCard({ configured, connected, folderId, restricted = {}, notice }: DriveCardProps) {
  const [pending, start] = useTransition();
  const [warn, setWarn] = useState(false);

  function test() {
    start(async () => {
      const res = await testDriveConnection();
      if (!res.ok) return void toast.error(res.error);
      setWarn(!!res.publicShare);
      toast.success("Drive connection works");
    });
  }

  function pick() {
    start(async () => {
      const r = await pickDriveFolder();
      if (!r.ok) return void toast.error(r.error);
      if (!r.id) return;
      const res = await saveDriveFolder(r.id);
      if (res.ok) toast.success("Drive folder saved");
      else toast.error(res.error);
    });
  }

  return (
    <li className="flex flex-col gap-2 px-3 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium">Google Drive</span>
        <span className="text-muted-foreground">Stores daily work updates</span>
        <span className="ml-auto flex items-center gap-2">
          <Badge variant={connected ? "secondary" : "outline"}>
            {!configured ? "Awaiting configuration" : connected ? "Connected" : "Not connected"}
          </Badge>
          {configured ? (
            <Button render={<a href="/api/integrations/google/start" />} size="sm" variant="outline">
              {connected ? "Reconnect" : "Connect"}
            </Button>
          ) : null}
          {connected ? (
            <>
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={pick}>
                Choose folder
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={test}>
                Test connection
              </Button>
            </>
          ) : null}
        </span>
      </div>
      {connected ? <p className="text-xs text-muted-foreground">Folder id: {folderId}</p> : null}
      {connected ? <RestrictedFolders restricted={restricted} /> : null}
      {notice ? <p role="status" className="text-xs">{notice}</p> : null}
      {warn ? (
        <p role="alert" className="text-xs text-destructive">
          This folder is shared with &quot;anyone with the link&quot;. Restrict it in Google Drive.
        </p>
      ) : null}
    </li>
  );
}

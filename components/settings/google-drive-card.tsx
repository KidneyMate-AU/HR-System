"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getPickerToken, saveDriveFolder, testDriveConnection } from "@/lib/drive/actions";

export type DriveCardProps = { configured: boolean; connected: boolean; folderId: string; notice?: string };

type PickerApi = {
  picker: {
    PickerBuilder: new () => {
      addView(v: unknown): unknown;
      setOAuthToken(t: string): unknown;
      setDeveloperKey(k: string): unknown;
      setCallback(cb: (d: { action: string; docs?: { id: string }[] }) => void): unknown;
      build(): { setVisible(v: boolean): void };
    };
    DocsView: new (id: string) => { setIncludeFolders(b: boolean): unknown; setSelectFolderEnabled(b: boolean): unknown; setMimeTypes(m: string): unknown };
    ViewId: { FOLDERS: string };
  };
};

function loadPicker(): Promise<PickerApi> {
  return new Promise((resolve, reject) => {
    const w = window as unknown as { gapi?: { load(n: string, cb: () => void): void }; google?: PickerApi };
    const ready = () => w.gapi!.load("picker", () => resolve(w.google!));
    if (w.gapi) return ready();
    const s = document.createElement("script");
    s.src = "https://apis.google.com/js/api.js";
    s.onload = ready;
    s.onerror = () => reject(new Error("Could not load the Google Picker."));
    document.head.appendChild(s);
  });
}

export function GoogleDriveCard({ configured, connected, folderId, notice }: DriveCardProps) {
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
      try {
        const t = await getPickerToken();
        if (!t.ok || !t.token || !t.apiKey) return void toast.error(t.ok ? "Picker unavailable" : t.error);
        const g = await loadPicker();
        const view = new g.picker.DocsView(g.picker.ViewId.FOLDERS);
        view.setIncludeFolders(true);
        view.setSelectFolderEnabled(true);
        view.setMimeTypes("application/vnd.google-apps.folder");
        const b = new g.picker.PickerBuilder();
        b.addView(view);
        b.setOAuthToken(t.token);
        b.setDeveloperKey(t.apiKey);
        b.setCallback(async (d) => {
          const id = d.action === "picked" ? d.docs?.[0]?.id : undefined;
          if (!id) return;
          const res = await saveDriveFolder(id);
          if (res.ok) toast.success("Drive folder saved");
          else toast.error(res.error);
        });
        b.build().setVisible(true);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Could not open the picker");
      }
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
      {notice ? <p role="status" className="text-xs">{notice}</p> : null}
      {warn ? (
        <p role="alert" className="text-xs text-destructive">
          This folder is shared with &quot;anyone with the link&quot;. Restrict it in Google Drive.
        </p>
      ) : null}
    </li>
  );
}

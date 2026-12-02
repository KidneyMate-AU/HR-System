"use client";

import { getPickerToken } from "@/lib/drive/actions";

type PickerApi = {
  picker: {
    PickerBuilder: new () => {
      addView(v: unknown): unknown;
      setOAuthToken(t: string): unknown;
      setDeveloperKey(k: string): unknown;
      setAppId(id: string): unknown;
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

/** Opens the Google Picker for one folder. `id` is undefined when the admin cancels. */
export async function pickDriveFolder(): Promise<{ ok: true; id?: string } | { ok: false; error: string }> {
  try {
    const t = await getPickerToken();
    if (!t.ok || !t.token || !t.apiKey || !t.appId) return { ok: false, error: t.ok ? "Picker unavailable" : t.error };
    const g = await loadPicker();
    const view = new g.picker.DocsView(g.picker.ViewId.FOLDERS);
    view.setIncludeFolders(true);
    view.setSelectFolderEnabled(true);
    view.setMimeTypes("application/vnd.google-apps.folder");
    return await new Promise((resolve) => {
      const b = new g.picker.PickerBuilder();
      b.addView(view);
      b.setOAuthToken(t.token!);
      b.setDeveloperKey(t.apiKey!);
      // Without the app id, picking a folder doesn't grant this app (drive.file) access to it.
      b.setAppId(t.appId!);
      b.setCallback((d) => {
        if (d.action === "picked") resolve({ ok: true, id: d.docs?.[0]?.id });
        else if (d.action === "cancel") resolve({ ok: true });
      });
      b.build().setVisible(true);
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not open the picker" };
  }
}

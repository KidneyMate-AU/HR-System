"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { verifyRestrictedFolderAction } from "@/lib/drive/actions";
import { RESTRICTED_CODES, RESTRICTED_LABEL, type RestrictedCode } from "@/lib/drive/finance-paths";
import { pickDriveFolder } from "./drive-picker";

type Props = { restricted: Record<string, { folderId: string; verifiedAt: string }> };

function Row({ code, current }: { code: RestrictedCode; current?: { folderId: string; verifiedAt: string } }) {
  const [pending, start] = useTransition();
  const [folderId, setFolderId] = useState<string | null>(null);
  const [people, setPeople] = useState<string[] | null>(null);
  const [ticked, setTicked] = useState(false);

  function choose() {
    start(async () => {
      const r = await pickDriveFolder();
      if (!r.ok) return void toast.error(r.error);
      if (!r.id) return;
      const v = await verifyRestrictedFolderAction({ code, folderId: r.id, confirmed: false });
      if (!v.ok) return void toast.error(v.error);
      setFolderId(r.id);
      setPeople(v.people ?? []);
      setTicked(false);
    });
  }

  function save() {
    start(async () => {
      const v = await verifyRestrictedFolderAction({ code, folderId: folderId!, confirmed: true });
      if (!v.ok) return void toast.error(v.error);
      toast.success("Restricted folder verified");
      setPeople(null);
    });
  }

  return (
    <div className="flex flex-col gap-1 border-t pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{code} {RESTRICTED_LABEL[code]}</span>
        <span className="text-xs text-muted-foreground">
          {current ? `Verified ${current.verifiedAt.slice(0, 10)} (folder ${current.folderId})` : "Not set. Documents aren't archived to Drive."}
        </span>
        <Button type="button" size="sm" variant="outline" className="ml-auto" disabled={pending} onClick={choose}>
          {current ? "Change folder" : "Choose folder"}
        </Button>
      </div>
      {people ? (
        <div className="flex flex-col gap-1 text-xs">
          <p>People with access to this folder:</p>
          <ul className="list-disc pl-5">{people.length ? people.map((p, i) => <li key={i}>{p}</li>) : <li>Only you</li>}</ul>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
            Only these people should see financial records
          </label>
          <Button type="button" size="sm" className="self-start" disabled={pending || !ticked} onClick={save}>
            Verify and save
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function RestrictedFolders({ restricted }: Props) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="text-xs text-muted-foreground">
        Restricted folders for agreements, finance and security records. Use folders only the right people can open, never the work-updates folder.
      </p>
      {RESTRICTED_CODES.map((c) => (
        <Row key={c} code={c} current={restricted[c]} />
      ))}
    </div>
  );
}

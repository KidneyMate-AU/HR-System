"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { reviewIpContribution, saveIpContribution } from "@/lib/compliance/actions";
import type { IpRow } from "@/lib/compliance/types";

export type IpPrefill = { contributedOn?: string; description?: string; taskId?: string | null; workUpdateId?: string | null };
const areaClass = "min-h-16 w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm";

function IpForm({ employeeId, row, prefill, onDone }: { employeeId: string; row?: IpRow; prefill?: IpPrefill; onDone?: () => void }) {
  const [pending, start] = useTransition();
  const [f, setF] = useState({
    contributedOn: row?.contributedOn ?? prefill?.contributedOn ?? "",
    project: row?.project ?? "",
    component: row?.component ?? "",
    description: row?.description ?? prefill?.description ?? "",
    references: (row?.references ?? []).join("\n"),
    preExistingIp: row?.preExistingIp ?? "",
    thirdPartyMaterials: row?.thirdPartyMaterials ?? "",
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((v) => ({ ...v, [k]: e.target.value }));
  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveIpContribution({
        ...f, id: row?.id, employeeId,
        references: f.references.split("\n").map((l) => l.trim()).filter(Boolean),
        taskId: row ? row.taskId : prefill?.taskId ?? null,
        workUpdateId: row ? row.workUpdateId : prefill?.workUpdateId ?? null,
      });
      if (r.ok) {
        toast.success("Saved");
        if (!row) setF((v) => ({ ...v, project: "", component: "", description: "", references: "", preExistingIp: "", thirdPartyMaterials: "" }));
        onDone?.();
      } else toast.error(r.error);
    });
  }
  return (
    <form onSubmit={submit} className="grid gap-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Date" type="date" required value={f.contributedOn} onChange={set("contributedOn")} className="w-40" />
        <Input aria-label="Project" placeholder="Project" required maxLength={200} value={f.project} onChange={set("project")} className="min-w-40 flex-1" />
        <Input aria-label="Component" placeholder="Component" required maxLength={200} value={f.component} onChange={set("component")} className="min-w-40 flex-1" />
      </div>
      <textarea aria-label="Description" className={areaClass} placeholder="What you contributed (5 to 2000 characters)" required minLength={5} maxLength={2000} value={f.description} onChange={set("description")} />
      <textarea aria-label="References" className={areaClass} placeholder="Reference links, one https URL per line (up to 10)" value={f.references} onChange={set("references")} />
      <Input aria-label="Pre-existing IP" placeholder="Pre-existing IP used (if any)" maxLength={2000} value={f.preExistingIp} onChange={set("preExistingIp")} />
      <Input aria-label="Third-party materials" placeholder="Third-party materials used (if any)" maxLength={2000} value={f.thirdPartyMaterials} onChange={set("thirdPartyMaterials")} />
      <Button type="submit" size="sm" className="w-fit" disabled={pending}>{row ? "Save changes" : "Add to IP register"}</Button>
    </form>
  );
}

function Entry({ employeeId, row, mode }: { employeeId: string; row: IpRow; mode: "admin" | "staff" }) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  if (editing) return <li className="p-2"><IpForm employeeId={employeeId} row={row} onDone={() => setEditing(false)} /></li>;
  return (
    <li className="grid gap-1 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{row.contributedOn} · {row.project} / {row.component}</span>
        {row.reviewedAt ? <Badge variant="secondary">Reviewed</Badge> : <Badge variant="outline">Not reviewed</Badge>}
      </div>
      <p className="whitespace-pre-wrap">{row.description}</p>
      {row.references.map((u) => <a key={u} href={u} className="break-all text-xs underline-offset-4 hover:underline" target="_blank" rel="noreferrer noopener">{u}</a>)}
      {row.reviewNote ? <p className="text-xs text-muted-foreground">Review note: {row.reviewNote}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {!row.reviewedAt ? <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Edit</Button> : null}
        {mode === "admin" && !row.reviewedAt ? (
          <>
            <Input aria-label="Review note" placeholder="Review note (optional)" className="w-56" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await reviewIpContribution(row.id, note); if (!r.ok) toast.error(r.error); })}>
              Mark reviewed
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}

export function IpRegister({ employeeId, rows, mode, prefill }: { employeeId: string; rows: IpRow[]; mode: "admin" | "staff"; prefill?: IpPrefill }) {
  return (
    <div className="grid gap-3">
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No contributions recorded.</p> : null}
      <ul className="divide-y rounded-lg border">
        {rows.map((r) => <Entry key={r.id} employeeId={employeeId} row={r} mode={mode} />)}
      </ul>
      <IpForm key={prefill?.workUpdateId ?? "new"} employeeId={employeeId} prefill={prefill} />
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { grantAccess, revokeAccess } from "@/lib/compliance/actions";
import { PATIENT_DATA_WARNING, SYSTEM_LABELS, type AccessRow, type AccessSystem } from "@/lib/compliance/types";

const selectClass = "h-8 rounded-lg border border-input bg-transparent px-2 text-sm";

function label(r: AccessRow) {
  return r.system === "other" && r.systemLabel ? r.systemLabel : SYSTEM_LABELS[r.system];
}

export function AccessRegister({ employeeId, rows, mode }: { employeeId: string; rows: AccessRow[]; mode: "admin" | "staff" }) {
  const [pending, start] = useTransition();
  const [system, setSystem] = useState<AccessSystem>("github");
  const [f, setF] = useState({ systemLabel: "", permissionLevel: "", justification: "", notes: "" });
  const [patient, setPatient] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((v) => ({ ...v, [k]: e.target.value }));

  function grant(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await grantAccess({ employeeId, system, ...f, productionPatientData: patient });
      if (r.ok) {
        toast.success("Access recorded");
        setF({ systemLabel: "", permissionLevel: "", justification: "", notes: "" });
        setPatient(false);
      } else toast.error(r.error);
    });
  }

  return (
    <div className="grid gap-3">
      <p role="note" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">{PATIENT_DATA_WARNING}</p>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No access recorded.</p> : null}
      <ul className="divide-y rounded-lg border text-sm">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="grid">
              <span className="font-medium">{label(r)}{r.permissionLevel ? ` · ${r.permissionLevel}` : ""}</span>
              <span className="text-xs text-muted-foreground">
                Granted {r.grantedOn}{r.revokedOn ? `, revoked ${r.revokedOn}` : ""}
              </span>
              {r.productionPatientData ? <span className="text-xs">Patient data: {r.justification}</span> : null}
            </span>
            <span className="flex items-center gap-2">
              {r.productionPatientData ? <Badge variant="destructive">Production patient data</Badge> : null}
              {r.revokedOn ? <Badge variant="outline">Revoked</Badge> : mode === "admin" ? (
                <Button size="sm" variant="outline" disabled={pending}
                  onClick={() => start(async () => { const x = await revokeAccess(r.id); if (!x.ok) toast.error(x.error); })}>
                  Revoke
                </Button>
              ) : <Badge variant="secondary">Active</Badge>}
            </span>
          </li>
        ))}
      </ul>
      {mode === "admin" ? (
        <form onSubmit={grant} className="grid gap-2 rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap gap-2">
            <select aria-label="System" className={selectClass} value={system} onChange={(e) => setSystem(e.target.value as AccessSystem)}>
              {Object.entries(SYSTEM_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {system === "other" ? <Input aria-label="System name" placeholder="System name" value={f.systemLabel} onChange={set("systemLabel")} className="w-44" /> : null}
            <Input aria-label="Permission level" placeholder="Permission level" value={f.permissionLevel} onChange={set("permissionLevel")} className="w-44" />
            <Input aria-label="Notes" placeholder="Notes" value={f.notes} onChange={set("notes")} className="min-w-40 flex-1" />
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={patient} onChange={(e) => setPatient(e.target.checked)} />
            Can reach identifiable production patient data
          </label>
          {patient ? <Input aria-label="Justification" placeholder="Justification (at least 20 characters)" value={f.justification} onChange={set("justification")} /> : null}
          <Button type="submit" size="sm" className="w-fit" disabled={pending}>Record access</Button>
        </form>
      ) : null}
    </div>
  );
}

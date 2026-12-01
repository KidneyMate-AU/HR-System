"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { UploadDialog } from "@/components/documents/upload-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { askContractor, attachComplianceEvidence, saveComplianceItem } from "@/lib/compliance/actions";
import { ITEM_LABELS, STATUS_LABELS, type ChecklistRow, type ComplianceStatus } from "@/lib/compliance/types";

const selectClass = "h-8 rounded-lg border border-input bg-transparent px-2 text-sm";
const evidenceLink = (id: string) => (
  <a className="text-sm underline-offset-4 hover:underline" href={`/api/documents/${id}?disposition=inline`} target="_blank" rel="noreferrer">
    View evidence
  </a>
);

function AdminRow({ employeeId, row }: { employeeId: string; row: ChecklistRow }) {
  const [pending, start] = useTransition();
  const [status, setStatus] = useState<ComplianceStatus>(row.status);
  const [notes, setNotes] = useState(row.notes);
  const [expiresOn, setExpiresOn] = useState(row.expiresOn);
  const run = (fn: () => ReturnType<typeof saveComplianceItem>, ok: string) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(ok);
      else toast.error(r.error);
    });
  return (
    <li className="grid gap-2 px-3 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{ITEM_LABELS[row.item]}</span>
        <span className="flex items-center gap-2">
          {row.evidenceVersionId ? evidenceLink(row.evidenceVersionId) : null}
          <Badge variant={row.status === "completed" ? "secondary" : row.status === "expired" ? "destructive" : "outline"}>
            {STATUS_LABELS[row.status]}
          </Badge>
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <select aria-label={`${ITEM_LABELS[row.item]} status`} className={selectClass} value={status} disabled={pending}
          onChange={(e) => setStatus(e.target.value as ComplianceStatus)}>
          {Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <Input aria-label={`${ITEM_LABELS[row.item]} notes`} className="min-w-40 flex-1" placeholder="Notes" maxLength={2000}
          value={notes} disabled={pending} onChange={(e) => setNotes(e.target.value)} />
        <Input aria-label={`${ITEM_LABELS[row.item]} expires on`} type="date" className="w-40" value={expiresOn} disabled={pending}
          onChange={(e) => setExpiresOn(e.target.value)} />
        <Button size="sm" disabled={pending}
          onClick={() => run(() => saveComplianceItem({ employeeId, item: row.item, status, notes, expiresOn: expiresOn || null }), "Saved")}>
          Save
        </Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => askContractor(employeeId, row.item), "Contractor notified")}>
          Ask contractor
        </Button>
      </div>
    </li>
  );
}

export function Checklist({ employeeId, rows, mode }: { employeeId: string; rows: ChecklistRow[]; mode: "admin" | "staff" }) {
  return (
    <ul className="divide-y rounded-lg border">
      {rows.map((r) =>
        mode === "admin" ? (
          <AdminRow key={r.item} employeeId={employeeId} row={r} />
        ) : (
          <li key={r.item} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <span>{ITEM_LABELS[r.item]}</span>
            <span className="flex items-center gap-2">
              {r.status === "requires_review" && !r.evidenceVersionId ? (
                <UploadDialog
                  employeeId={employeeId}
                  triggerLabel="Upload evidence"
                  triggerVariant="outline"
                  allowedTypes={["compliance_evidence"]}
                  onUploaded={(versionId) => attachComplianceEvidence(r.item, versionId)}
                />
              ) : null}
              <Badge variant="outline">
                {r.status === "requires_review" && r.evidenceVersionId ? "Evidence submitted" : STATUS_LABELS[r.status]}
              </Badge>
            </span>
          </li>
        ),
      )}
    </ul>
  );
}

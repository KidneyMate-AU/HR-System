"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveAssessment } from "@/lib/compliance/actions";
import { STATUS_LABELS, TOPIC_LABELS, TRACKING_ONLY, type AssessmentRow, type ComplianceStatus } from "@/lib/compliance/types";

function Row({ row }: { row: AssessmentRow }) {
  const [pending, start] = useTransition();
  const [status, setStatus] = useState<ComplianceStatus>(row.status);
  const [notes, setNotes] = useState(row.notes);
  return (
    <li className="flex flex-wrap items-end gap-2 px-3 py-2 text-sm">
      <span className="w-full font-medium sm:w-60">{TOPIC_LABELS[row.topic]}</span>
      <select aria-label={`${TOPIC_LABELS[row.topic]} status`} className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm" value={status}
        onChange={(e) => setStatus(e.target.value as ComplianceStatus)}>
        {Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <Input aria-label={`${TOPIC_LABELS[row.topic]} notes`} className="min-w-40 flex-1" placeholder="Notes" maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <Button size="sm" disabled={pending}
        onClick={() => start(async () => { const r = await saveAssessment({ topic: row.topic, status, notes }); if (r.ok) toast.success("Saved"); else toast.error(r.error); })}>
        Save
      </Button>
    </li>
  );
}

export function Assessments({ rows }: { rows: AssessmentRow[] }) {
  return (
    <div className="grid max-w-4xl gap-3">
      <p role="note" className="rounded-lg border px-3 py-2 text-sm">{TRACKING_ONLY}</p>
      <ul className="divide-y rounded-lg border">{rows.map((r) => <Row key={r.topic} row={r} />)}</ul>
    </div>
  );
}

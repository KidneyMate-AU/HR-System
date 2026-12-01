"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CorrectionDialog, type CorrectableShift } from "@/components/attendance/correction-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { approveDay, rejectDay, requestCorrection } from "@/lib/attendance/admin-actions";
import type { DayStatus } from "@/lib/attendance/admin-queries";
import type { ActionResult } from "@/lib/auth/actions";
import { terms } from "@/lib/terms";
import type { SupportedTimeZone } from "@/lib/time/zones";

export const STATUS_LABEL: Record<DayStatus, string> = {
  in_progress: "In progress", pending_review: "Pending review", approved: "Approved",
  rejected: "Rejected", incomplete: "Incomplete", correction_requested: "Correction requested",
};

type Props = {
  employeeId: string; date: string; name: string; personType: "employee" | "contractor";
  status: DayStatus; needsEvaluation: boolean; shifts: CorrectableShift[]; tz: SupportedTimeZone;
  /** Link to the full day page; omitted when already on it. */
  detailHref?: string; children: React.ReactNode;
};

export function ExceptionRow({ employeeId, date, name, personType, status, needsEvaluation, shifts, tz, detailHref, children }: Props) {
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const stable = !needsEvaluation;
  const canApprove = stable && ["pending_review", "rejected", "correction_requested"].includes(status);
  const canReject = stable && ["pending_review", "correction_requested"].includes(status);
  const canRequest = stable && ["pending_review", "rejected", "incomplete"].includes(status);

  function decide(fn: (i: unknown) => Promise<ActionResult>, done: string) {
    startTransition(async () => {
      const result = await fn({ employeeId, date, reason });
      if (result.ok) { toast.success(done); setReason(""); } else toast.error(result.error);
    });
  }

  return (
    <li className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium">{name} <span className="text-sm font-normal text-muted-foreground">({terms(personType).person}) {date}</span></p>
        <Badge variant={status === "incomplete" ? "destructive" : "secondary"}>{STATUS_LABEL[status]}</Badge>
        {detailHref ? <Link href={detailHref} className="ml-auto text-sm underline">Open day</Link> : null}
      </div>
      {needsEvaluation ? <p className="text-sm text-muted-foreground">Re-evaluating after a recent change. Refresh in a minute to decide.</p> : null}
      {children}
      {canReject || canRequest ? (
        <label className="flex flex-col gap-1 text-sm">
          Reason or note (required to reject or request a correction; the note is visible to the staff member)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} disabled={pending} rows={2} maxLength={1000}
            className="rounded-lg border bg-background px-2.5 py-1.5 text-sm" />
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {canApprove ? <Button type="button" disabled={pending} onClick={() => decide(approveDay, "Day approved")}>Approve</Button> : null}
        {canRequest ? <Button type="button" variant="outline" disabled={pending} onClick={() => decide(requestCorrection, "Correction requested")}>Request correction</Button> : null}
        {canReject ? <Button type="button" variant="outline" disabled={pending} onClick={() => decide(rejectDay, "Day rejected")}>Reject</Button> : null}
        <CorrectionDialog shifts={shifts} tz={tz} />
      </div>
    </li>
  );
}

"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CompareView } from "@/components/availability/compare-view";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/auth/actions";
import type { ReviewItem } from "@/lib/availability/queries";
import { terms } from "@/lib/terms";
import { zoneShortLabel } from "@/lib/time/zones";

type Decision = "approved" | "rejected" | "changes_requested";
type Props = { items: ReviewItem[]; review: (input: unknown) => Promise<ActionResult> };

function Item({ item, review }: { item: ReviewItem; review: Props["review"] }) {
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const s = item.submission;

  function decide(decision: Decision) {
    startTransition(async () => {
      const result = await review({ id: s.id, decision, reason });
      if (result.ok) toast.success(decision === "approved" ? "Availability approved" : "Decision recorded");
      else toast.error(result.error);
    });
  }

  return (
    <li className="flex flex-col gap-3 rounded-lg border p-3">
      <div>
        <p className="font-medium">{item.personName} <span className="text-sm font-normal text-muted-foreground">({terms(item.personType).person})</span></p>
        <p className="text-xs text-muted-foreground">{s.periodStart} to {s.periodEnd}</p>
      </div>
      <CompareView start={s.periodStart} end={s.periodEnd} current={item.current} proposed={s.days} zoneLabel={zoneShortLabel(s.entryTz)} />
      <label className="flex flex-col gap-1 text-sm">
        Reason (required to reject or request changes)
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} disabled={pending} rows={2} maxLength={1000}
          className="rounded-lg border bg-background px-2.5 py-1.5 text-sm" />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pending} onClick={() => decide("approved")}>Approve</Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => decide("changes_requested")}>Request changes</Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => decide("rejected")}>Reject</Button>
      </div>
    </li>
  );
}

export function ReviewList({ items, review }: Props) {
  if (!items.length) return <p className="text-sm text-muted-foreground">No submissions are waiting for review.</p>;
  return <ul className="flex flex-col gap-3">{items.map((i) => <Item key={i.submission.id} item={i} review={review} />)}</ul>;
}

"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { WindowEditor } from "@/components/availability/window-editor";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/auth/actions";
import type { DayView } from "@/lib/availability/queries";
import type { SupportedTimeZone } from "@/lib/time/zones";

type Props = {
  dates: string[];
  labels: string[];
  entryTz: SupportedTimeZone;
  zoneLabel: string;
  requestId: string | null;
  initial: DayView[];
  /** The latest submission's days, in its own period order; copied onto this period shifted by whole weeks. */
  previous: { periodStart: string; days: DayView[] } | null;
  submit: (input: unknown) => Promise<ActionResult>;
};

const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

function build(dates: string[], from: DayView[], offset: number): DayView[] {
  const byDate = new Map(from.map((d) => [shift(d.date, offset), d]));
  return dates.map((date) => ({ date, unavailable: byDate.get(date)?.unavailable ?? false,
    windows: (byDate.get(date)?.windows ?? []).map((w) => ({ ...w })) }));
}

export function WeekGrid({ dates, labels, entryTz, zoneLabel, requestId, initial, previous, submit }: Props) {
  const [days, setDays] = useState(() => build(dates, initial, 0));
  const [pending, startTransition] = useTransition();

  function copyPrevious() {
    if (!previous) return;
    // Shift by 7 days, or 14 for a fortnight, so the latest period lands directly before this one.
    const span = Math.round((Date.parse(`${dates[0]}T00:00:00Z`) - Date.parse(`${previous.periodStart}T00:00:00Z`)) / 86400000);
    setDays(build(dates, previous.days, span > 0 ? span : 7));
  }

  function onSubmit() {
    startTransition(async () => {
      const result = await submit({ periodStart: dates[0], periodEnd: dates[dates.length - 1], entryTz, requestId, days });
      if (result.ok) toast.success("Availability submitted for approval");
      else toast.error(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">Times are entered in {zoneLabel} time. Dates you leave empty count as unavailable.</p>
      <div className="grid gap-3 md:grid-cols-2">
        {days.map((d, i) => (
          <WindowEditor key={d.date} label={labels[i] ?? d.date} day={d} disabled={pending}
            onChange={(next) => setDays((cur) => cur.map((x, j) => (j === i ? next : x)))} />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={pending || !previous} onClick={copyPrevious}>Copy previous week</Button>
        <Button type="button" disabled={pending} onClick={onSubmit}>{pending ? "Submitting…" : "Submit for approval"}</Button>
      </div>
    </div>
  );
}

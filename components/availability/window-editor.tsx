"use client";

import { PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DayView } from "@/lib/availability/queries";

type Props = { label: string; day: DayView; disabled: boolean; onChange: (day: DayView) => void };

/** One date: any number of windows, or the date marked unavailable. */
export function WindowEditor({ label, day, disabled, onChange }: Props) {
  const setWindow = (i: number, key: "start" | "end", value: string) =>
    onChange({ ...day, windows: day.windows.map((w, j) => (j === i ? { ...w, [key]: value } : w)) });
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3" data-date={day.date}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={day.unavailable} disabled={disabled}
            onChange={(e) => onChange({ ...day, unavailable: e.target.checked, windows: e.target.checked ? [] : day.windows })} />
          Unavailable
        </label>
      </div>
      {day.unavailable ? null : (
        <>
          {day.windows.length === 0 ? <p className="text-xs text-muted-foreground">No windows: counted as unavailable.</p> : null}
          {day.windows.map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input type="time" aria-label={`${label} window ${i + 1} start`} value={w.start} disabled={disabled}
                onChange={(e) => setWindow(i, "start", e.target.value)} className="w-32" />
              <span aria-hidden>–</span>
              <Input type="time" aria-label={`${label} window ${i + 1} end`} value={w.end} disabled={disabled}
                onChange={(e) => setWindow(i, "end", e.target.value)} className="w-32" />
              <Button type="button" variant="ghost" size="icon" disabled={disabled} aria-label={`Remove ${label} window ${i + 1}`}
                onClick={() => onChange({ ...day, windows: day.windows.filter((_, j) => j !== i) })}>
                <Trash2Icon />
              </Button>
            </div>
          ))}
          <div>
            <Button type="button" variant="outline" size="sm" disabled={disabled}
              onClick={() => onChange({ ...day, windows: [...day.windows, { start: "09:00", end: "17:00" }] })}>
              <PlusIcon /> Add window
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

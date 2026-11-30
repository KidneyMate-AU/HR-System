"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { correctPunch } from "@/lib/attendance/admin-actions";
import { formatInZone, type SupportedTimeZone } from "@/lib/time/zones";
import { zonedTimeToUtc } from "@/lib/time/work-date";

export type CorrectableShift = { id: string; clockOn: string; clockOff: string | null; breaks: { id: string; start: string; end: string | null }[] };
type Target = { key: string; label: string; kind: "shift" | "break"; id: string; field: string; current: string | null; blocked?: string };

function targets(shifts: CorrectableShift[], tz: SupportedTimeZone): Target[] {
  const t = (iso: string | null) => (iso ? formatInZone(new Date(iso), tz, "HH:mm") : "open");
  return shifts.flatMap((s, i) => {
    const n = shifts.length > 1 ? ` (shift ${i + 1})` : "";
    const openBreak = s.breaks.find((b) => !b.end);
    return [
      { key: `${s.id}:on`, label: `Clock on ${t(s.clockOn)}${n}`, kind: "shift", id: s.id, field: "clock_on_at", current: s.clockOn },
      { key: `${s.id}:off`, label: `Clock off ${t(s.clockOff)}${n}`, kind: "shift", id: s.id, field: "clock_off_at", current: s.clockOff,
        blocked: !s.clockOff && openBreak ? openBreak.id : undefined },
      ...s.breaks.flatMap((b): Target[] => [
        { key: `${b.id}:s`, label: `Break start ${t(b.start)}${n}`, kind: "break", id: b.id, field: "start_at", current: b.start },
        { key: `${b.id}:e`, label: `Break end ${t(b.end)}${n}`, kind: "break", id: b.id, field: "end_at", current: b.end },
      ]),
    ] satisfies Target[];
  });
}

/** Claimed clock times (ISO) from a request: the dialog walks through the ones that differ from the record. */
export type Prefill = { start: string | null; end: string | null };
type Step = { key: string; at: string };

function steps(p: Prefill, shifts: CorrectableShift[]): Step[] {
  const first = shifts[0];
  const last = shifts[shifts.length - 1];
  return [
    ...(p.start && first && Date.parse(p.start) !== Date.parse(first.clockOn) ? [{ key: `${first.id}:on`, at: p.start }] : []),
    ...(p.end && last && (!last.clockOff || Date.parse(p.end) !== Date.parse(last.clockOff)) ? [{ key: `${last.id}:off`, at: p.end }] : []),
  ];
}

export function CorrectionDialog({ shifts, tz, prefill, label = "Correct a punch", onApplied }: {
  shifts: CorrectableShift[]; tz: SupportedTimeZone; prefill?: Prefill; label?: string; onApplied?: () => void;
}) {
  const all = targets(shifts, tz);
  const [queue, setQueue] = useState<Step[]>([]);
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(all[0]?.key ?? "");
  const target = all.find((x) => x.key === key);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  function choose(k: string, at?: string) {
    setKey(k);
    const x = all.find((a) => a.key === k);
    // An open end has no current value: start from now.
    const base = new Date(at ?? x?.current ?? new Date().toISOString());
    setDate(formatInZone(base, tz, "yyyy-MM-dd"));
    setTime(formatInZone(base, tz, "HH:mm"));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!target || !date || !time) return;
    startTransition(async () => {
      const result = await correctPunch({
        kind: target.kind, id: target.id, field: target.field, reason,
        value: zonedTimeToUtc(date, time, tz).toISOString(),
      });
      if (!result.ok) return void toast.error(result.error);
      toast.success("Correction recorded");
      const [, next] = queue;
      setQueue(queue.slice(1));
      if (next) return choose(next.key, next.at);
      setOpen(false);
      setReason("");
      onApplied?.();
    });
  }

  if (!all.length) return null;
  return (
    <Dialog open={open} onOpenChange={(o) => {
      setOpen(o);
      if (!o) return;
      const q = prefill ? steps(prefill, shifts) : [];
      setQueue(q);
      if (q[0]) choose(q[0].key, q[0].at); else choose(key);
    }}>
      <DialogTrigger render={<Button type="button" variant="outline" />}>{label}</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Correct a punch</DialogTitle>
            <DialogDescription>The original value is kept. Times are in {tz === "Asia/Dhaka" ? "Dhaka" : "Melbourne"} time and can&apos;t be in the future.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="corr-target">Punch</Label>
            <select id="corr-target" value={key} onChange={(e) => choose(e.target.value)} disabled={pending}
              className="h-8 rounded-lg border bg-background px-2 text-sm">
              {all.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
          </div>
          {target?.blocked ? (
            <div role="alert" className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
              <p className="font-medium">End the open break first.</p>
              <p className="text-muted-foreground">This shift can&apos;t be closed while its break is still open. Correct the break end, then the clock off.</p>
              <Button type="button" variant="outline" className="self-start" onClick={() => choose(`${target.blocked}:e`)}>Correct the break end</Button>
            </div>
          ) : (
            <>
              <div className="flex gap-3">
                <div className="flex flex-1 flex-col gap-1.5">
                  <Label htmlFor="corr-date">Date</Label>
                  <Input id="corr-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} disabled={pending} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="corr-time">Time</Label>
                  <Input id="corr-time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} disabled={pending} />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="corr-reason">Reason (required)</Label>
                <textarea id="corr-reason" required minLength={5} maxLength={500} rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
                  disabled={pending} className="rounded-lg border bg-background px-2.5 py-1.5 text-sm" />
              </div>
            </>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pending || !!target?.blocked || reason.trim().length < 5}>{pending ? "Saving…" : "Save correction"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

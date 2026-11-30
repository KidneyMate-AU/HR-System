"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExplanationDialog, type ExplainTarget } from "@/components/attendance/explanation-dialog";
import { LiveTimer } from "@/components/attendance/live-timer";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { punch, type PunchResult } from "@/lib/attendance/actions";
import type { Outstanding } from "@/lib/attendance/queries";

type Action = "clock_on" | "start_break" | "end_break" | "clock_off";
type Props = {
  state: "off" | "working" | "on_break";
  netMs: number;
  breakMs: number;
  outstanding: Outstanding[];
  /** Set when the open shift started on an earlier work date than today. */
  shiftDate?: string;
};

const MAX_RETRIES = 3;
const LABEL: Record<Action, string> = { clock_on: "Clock On", start_break: "Start Break", end_break: "End Break", clock_off: "Clock Off" };
const BIG = "h-14 min-h-14 w-full text-base";

export function PunchPanel({ state, netMs, breakMs, outstanding, shiftDate }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirmOff, setConfirmOff] = useState(false);
  const [explain, setExplain] = useState<ExplainTarget | null>(null);
  // One key per press, reused across network retries of that press.
  const pressKey = useRef<string | null>(null);
  const afterExplain = useRef<string | null>(null);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") router.refresh(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [router]);

  function press(action: Action, endOpenBreak = false) {
    if (pending) return;
    pressKey.current = crypto.randomUUID();
    const key = pressKey.current;
    start(async () => {
      let res: PunchResult | null = null;
      for (let attempt = 0; attempt <= MAX_RETRIES && !res; attempt++) {
        try {
          res = await punch({ action, key, endOpenBreak });
        } catch {
          // Network error only: the same key makes the retry safe.
        }
      }
      if (!res) return void toast.error("Could not reach the server. Check your connection and try again.");
      if (!res.ok) {
        toast.error(res.error);
        return router.refresh();
      }
      if (res.explanationRequired) setExplain({ shiftId: res.shiftId, kind: res.explanationRequired });
      // With a reason still to give, go on to the work update once that dialog closes.
      const next = action === "clock_off" && res.workDate ? `/work-updates?date=${res.workDate}` : null;
      if (next && res.explanationRequired) afterExplain.current = next;
      else if (next) router.push(next);
    });
  }

  return (
    <section aria-label="Attendance" className="flex flex-col gap-3 rounded-lg border p-3">
      {shiftDate ? <p className="text-sm text-muted-foreground">Your open shift started on {shiftDate}.</p> : null}
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Net time</dt>
          <dd className="text-2xl font-semibold"><LiveTimer key={`n${netMs}`} baseMs={netMs} running={state === "working"} /></dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Break time</dt>
          <dd className="text-2xl font-semibold"><LiveTimer key={`b${breakMs}`} baseMs={breakMs} running={state === "on_break"} /></dd>
        </div>
      </dl>

      {state === "off" ? (
        <Button className={BIG} disabled={pending} onClick={() => press("clock_on")}>{LABEL.clock_on}</Button>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button className={BIG} disabled={pending} onClick={() => press(state === "working" ? "start_break" : "end_break")}>
            {state === "working" ? LABEL.start_break : LABEL.end_break}
          </Button>
          <Button className={BIG} variant="outline" disabled={pending}
            onClick={() => (state === "on_break" ? setConfirmOff(true) : press("clock_off"))}>{LABEL.clock_off}</Button>
        </div>
      )}

      {outstanding.length ? (
        <ul className="flex flex-col gap-2 text-sm">
          {outstanding.map((o) => (
            <li key={`${o.shiftId}-${o.kind}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/15 px-3 py-2 text-amber-900 dark:text-amber-200">
              <span>Reason needed for your clock {o.kind === "clock_on" ? "on" : "off"} on {o.workDate}</span>
              <Button size="sm" variant="outline" onClick={() => setExplain({ shiftId: o.shiftId, kind: o.kind })}>Add reason</Button>
            </li>
          ))}
        </ul>
      ) : null}

      <AlertDialog open={confirmOff} onOpenChange={setConfirmOff}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clock off?</AlertDialogTitle>
            <AlertDialogDescription>You&apos;re on a break. Clock off and end the break now?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => press("clock_off", true)}>Clock Off</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ExplanationDialog target={explain} onClose={() => { setExplain(null); const next = afterExplain.current; afterExplain.current = null; if (next) router.push(next); }} />
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import {
  formatInZone,
  SUPPORTED_TIMEZONES,
  zoneShortLabel,
  type SupportedTimeZone,
} from "@/lib/time/zones";

/**
 * Wall-clock time in `timeZone`, ticking every second. Display only. With `showZone`
 * the city name is shown beside the time; otherwise it is for screen readers only.
 */
export function LiveClock({
  timeZone,
  showZone = false,
}: {
  timeZone: SupportedTimeZone;
  showZone?: boolean;
}) {
  // Null until mounted, so the server render and hydration never disagree on the time.
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const zoneLabel = SUPPORTED_TIMEZONES.find((z) => z.id === timeZone)?.label ?? timeZone;
  const instant = now === null ? null : new Date(now);

  const clock = (
    <time
      dateTime={instant?.toISOString()}
      title={zoneLabel}
      className="inline-block min-w-[8ch] font-mono text-sm tabular-nums text-foreground"
    >
      {instant ? formatInZone(instant, timeZone, "HH:mm:ss") : "--:--:--"}
      {showZone ? null : <span className="sr-only"> {zoneLabel}</span>}
    </time>
  );
  if (!showZone) return clock;

  return (
    <span className="inline-flex items-baseline gap-1.5">
      {clock}
      <span className="text-xs text-muted-foreground">{zoneShortLabel(timeZone)}</span>
    </span>
  );
}

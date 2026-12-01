"use client";

import { useEffect, useState } from "react";

export function formatHms(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** baseMs is the server's value at render; while running it grows by the time since this mounted (re-key on baseMs). */
export function LiveTimer({ baseMs, running }: { baseMs: number; running: boolean }) {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  return <span className="tabular-nums">{formatHms(baseMs + (running ? now - start : 0))}</span>;
}

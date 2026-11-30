import type { AttendanceRules } from "@/lib/attendance/rules-config";
import { windowMinutes } from "@/lib/time/work-date";

export type DayInput = {
  shifts: {
    clockOnAt: Date;
    clockOffAt: Date | null;
    breaks: { startAt: Date; endAt: Date | null }[];
    explanationOutstanding: boolean;
  }[];
  windows: { startsAt: Date; endsAt: Date }[];
  rules: AttendanceRules;
  now: Date;
};

export type RuleName = "clock_on" | "clock_off" | "duration" | "absolute" | "coverage" | "validity";
export type RuleResult = { rule: RuleName; passed: boolean; detail: string };

export type DayEvaluation = {
  status: "in_progress" | "pending_review" | "approved" | "incomplete";
  scheduledMin: number;
  netMin: number;
  breakMin: number;
  ruleResults: RuleResult[];
};

type Span = [number, number];

/** Whole minutes since the epoch; seconds are truncated so 09:30:59 compares as 09:30. */
const minuteOf = (d: Date) => Math.floor(d.getTime() / 60000);
const overlaps = (a: Span, b: Span) => a[0] < b[1] && b[0] < a[1];

/** Design §9: one day's shifts against its approved windows. Pure: no I/O, `now` is passed in. */
export function evaluateDay({ shifts, windows, rules, now }: DayInput): DayEvaluation {
  const nowMin = minuteOf(now);
  const scheduledMin = windowMinutes(windows);

  // Touching or overlapping windows form one block, so a scheduled gap is never a block.
  const blocks: Span[] = [];
  for (const [s, e] of windows.map((w): Span => [minuteOf(w.startsAt), minuteOf(w.endsAt)]).sort((a, b) => a[0] - b[0])) {
    const last = blocks.at(-1);
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else blocks.push([s, e]);
  }

  const day = shifts
    .map((s) => {
      const on = minuteOf(s.clockOnAt);
      const off = s.clockOffAt ? minuteOf(s.clockOffAt) : null;
      const end = off ?? nowMin;
      const breaks = s.breaks
        .map((b): [number, number | null] => [minuteOf(b.startAt), b.endAt ? minuteOf(b.endAt) : null])
        .sort((a, b) => a[0] - b[0]);
      const work: Span[] = [];
      let cur = on;
      let breakMin = 0;
      for (const [bs, be] of breaks) {
        breakMin += Math.max(0, (be ?? end) - bs);
        if (bs > cur) work.push([cur, Math.min(bs, end)]);
        cur = Math.max(cur, be ?? end);
      }
      if (end > cur) work.push([cur, end]);
      return { on, off, end, breaks, work, breakMin, explanationOutstanding: s.explanationOutstanding };
    })
    .sort((a, b) => a.on - b.on);

  const breakMin = day.reduce((sum, s) => sum + s.breakMin, 0);
  const netMin = day.reduce((sum, s) => sum + Math.max(0, s.end - s.on - s.breakMin), 0);

  // Rule 6: record validity.
  const invalid: string[] = [];
  day.forEach((s, i) => {
    const n = `Shift ${i + 1}`;
    const prev = day[i - 1];
    if (s.off !== null && s.off < s.on) invalid.push(`${n} clocks off before it clocks on`);
    if (prev && s.on === prev.on) invalid.push(`${n} duplicates shift ${i}`);
    else if (prev && s.on < prev.end) invalid.push(`${n} overlaps shift ${i}`);
    let prevEnd = s.on;
    for (const [bs, be] of s.breaks) {
      if (be === null && s.off !== null) invalid.push(`${n} has an unfinished break`);
      if (bs < prevEnd || (be ?? s.end) < bs || (be ?? bs) > s.end) invalid.push(`${n} has an impossible break`);
      prevEnd = be ?? s.end;
    }
  });

  const openShift = day.find((s) => s.off === null);
  const validityIssues = [
    ...(openShift ? ["A shift is still open"] : []),
    ...invalid,
    ...(blocks.length ? [] : ["No approved availability for this day"]),
  ];
  const ruleResults: RuleResult[] = [
    { rule: "validity", passed: validityIssues.length === 0, detail: validityIssues.join("; ") || "Records are complete and valid" },
  ];
  if (day.some((s) => s.explanationOutstanding)) {
    ruleResults.push({ rule: "validity", passed: false, detail: "explanation outstanding" });
  }
  const result = (status: DayEvaluation["status"]): DayEvaluation => ({ status, scheduledMin, netMin, breakMin, ruleResults });

  if (openShift) {
    const deadline = blocks.length
      ? blocks[blocks.length - 1]![1] + rules.missingClockOffAfterFinishMin
      : openShift.on + rules.missingClockOffNoScheduleHours * 60;
    return result(nowMin > deadline ? "incomplete" : "in_progress");
  }
  if (invalid.length) return result("incomplete");

  if (rules.absoluteRange.enabled) {
    const [lo, hi] = [rules.absoluteRange.minHours * 60, rules.absoluteRange.maxHours * 60];
    ruleResults.push({ rule: "absolute", passed: netMin >= lo && netMin <= hi, detail: `Net ${netMin} min; allowed ${lo}–${hi} min` });
  }
  if (!blocks.length) return result("pending_review");

  const onTol = rules.clockOnToleranceMin;
  const offTol = rules.clockOffToleranceMin;
  const onFails: string[] = [];
  const offFails: string[] = [];
  const coverFails: string[] = [];
  const firstOf = new Map<Span, number[]>();
  const lastOf = new Map<Span, number[]>();
  day.forEach((s, i) => {
    const n = `Shift ${i + 1}`;
    const assoc = blocks.filter((b) => s.work.some((w) => overlaps(w, b)));
    const first = assoc[0];
    const last = assoc.at(-1);
    if (!first || !last) {
      coverFails.push(`${n} is outside every approved window`);
      return;
    }
    firstOf.set(first, [...(firstOf.get(first) ?? []), s.on]);
    lastOf.set(last, [...(lastOf.get(last) ?? []), s.end]);
    // Rule 5: each working interval inside one window block widened by the tolerances.
    if (!s.work.every((w) => blocks.some((b) => w[0] >= b[0] - onTol && w[1] <= b[1] + offTol))) {
      coverFails.push(`${n} has working time outside approved availability`);
    }
  });
  // Rules 1 and 2 are per window: earliest clock-on and latest clock-off of the shifts that start or end there,
  // so a clock-off and clock-on inside one window (or a break across a gap) is not checked.
  blocks.forEach((b, i) => {
    const w = blocks.length > 1 ? `Window ${i + 1}: ` : "";
    const ons = firstOf.get(b);
    const offs = lastOf.get(b);
    const onDelta = ons ? Math.min(...ons) - b[0] : 0;
    const offDelta = offs ? Math.max(...offs) - b[1] : 0;
    if (Math.abs(onDelta) > onTol) onFails.push(`${w}clocked on ${Math.abs(onDelta)} min ${onDelta > 0 ? "late" : "early"}`);
    if (Math.abs(offDelta) > offTol) offFails.push(`${w}clocked off ${Math.abs(offDelta)} min ${offDelta > 0 ? "late" : "early"}`);
  });

  const durDelta = netMin - scheduledMin;
  ruleResults.push(
    { rule: "clock_on", passed: !onFails.length, detail: onFails.join("; ") || `Within ${onTol} min of the scheduled start` },
    { rule: "clock_off", passed: !offFails.length, detail: offFails.join("; ") || `Within ${offTol} min of the scheduled finish` },
    {
      rule: "duration",
      passed: Math.abs(durDelta) <= rules.durationToleranceMin,
      detail: `Net ${netMin} min vs scheduled ${scheduledMin} min (tolerance ${rules.durationToleranceMin} min)`,
    },
    { rule: "coverage", passed: !coverFails.length, detail: coverFails.join("; ") || "Working time is within approved availability" },
  );

  return result(ruleResults.every((r) => r.passed) ? "approved" : "pending_review");
}

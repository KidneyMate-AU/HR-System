import { describe, expect, it } from "vitest";
import { evaluateDay, type DayEvaluation } from "@/lib/attendance/rules";
import { DEFAULT_ATTENDANCE_RULES } from "@/lib/attendance/rules-config";
import { zonedTimeToUtc } from "@/lib/time/work-date";

const DAY = "2026-12-01";
const t = (hhmm: string, date = DAY) => new Date(`${date}T${hhmm.length === 5 ? `${hhmm}:00` : hhmm}Z`);
const win = (a: string, b: string) => ({ startsAt: t(a), endsAt: t(b) });
const shift = (on: string, off: string | null, breaks: [string, string | null][] = []) => ({
  clockOnAt: t(on),
  clockOffAt: off ? t(off) : null,
  breaks: breaks.map(([s, e]) => ({ startAt: t(s), endAt: e ? t(e) : null })),
  explanationOutstanding: false,
});
const NINE_TO_FIVE = [win("09:00", "17:00")];
const LATE = t("23:59");

function evaluate(shifts: ReturnType<typeof shift>[], windows = NINE_TO_FIVE, rules = DEFAULT_ATTENDANCE_RULES, now = LATE) {
  return evaluateDay({ shifts, windows, rules, now });
}
const rule = (e: DayEvaluation, name: string) => e.ruleResults.find((r) => r.rule === name);

describe("evaluateDay (R§24)", () => {
  it("09:00 on, 12:00-13:00 break, 17:00 off is 7 h net, 1 h break, approved", () => {
    const e = evaluate([shift("09:00", "17:00", [["12:00", "13:00"]])]);
    expect(e).toMatchObject({ netMin: 420, breakMin: 60, scheduledMin: 480, status: "approved" });
    expect(e.ruleResults.every((r) => r.passed)).toBe(true);
  });

  it("clock-on at 08:30 and 09:30 passes; 09:31 fails and goes to review", () => {
    expect(rule(evaluate([shift("08:30", "17:00")]), "clock_on")?.passed).toBe(true);
    expect(rule(evaluate([shift("09:30", "17:00")]), "clock_on")?.passed).toBe(true);
    const late = evaluate([shift("09:31", "17:00")]);
    expect(rule(late, "clock_on")?.passed).toBe(false);
    expect(late.status).toBe("pending_review");
  });

  it("truncates seconds: 09:30:59 counts as 09:30", () => {
    expect(rule(evaluate([shift("09:30:59", "17:00")]), "clock_on")?.passed).toBe(true);
  });

  it("clock-off at 16:30 and 17:30 passes; 17:31 fails", () => {
    expect(rule(evaluate([shift("09:00", "16:30")]), "clock_off")?.passed).toBe(true);
    expect(rule(evaluate([shift("09:00", "17:30")]), "clock_off")?.passed).toBe(true);
    expect(rule(evaluate([shift("09:00", "17:31")]), "clock_off")?.passed).toBe(false);
  });

  it("an 8 h schedule accepts 7 to 9 net hours", () => {
    const dur = (breaks: [string, string][]) => rule(evaluate([shift("09:00", "17:00", breaks)]), "duration")?.passed;
    expect(dur([])).toBe(true);
    expect(dur([["12:00", "13:00"]])).toBe(true);
    expect(dur([["12:00", "13:01"]])).toBe(false);
    const long = (on: string, off: string) =>
      rule(evaluate([shift(on, off)], [win("08:00", "16:00")]), "duration")?.passed;
    expect(long("07:30", "16:30")).toBe(true); // 9 h
    expect(long("07:30", "16:31")).toBe(false);
  });

  it("absolute range when enabled: exactly 5 h and 10 h pass; 4:59 and 10:01 fail", () => {
    const rules = { ...DEFAULT_ATTENDANCE_RULES, absoluteRange: { enabled: true, minHours: 5, maxHours: 10 } };
    const abs = (on: string, off: string) => rule(evaluate([shift(on, off)], NINE_TO_FIVE, rules), "absolute")?.passed;
    expect(abs("09:00", "14:00")).toBe(true);
    expect(abs("08:00", "18:00")).toBe(true);
    expect(abs("09:00", "13:59")).toBe(false);
    expect(abs("08:00", "18:01")).toBe(false);
    expect(rule(evaluate([shift("09:00", "14:00")]), "absolute")).toBeUndefined();
  });

  it("no approved windows goes to pending_review", () => {
    const e = evaluate([shift("09:00", "17:00")], []);
    expect(e.status).toBe("pending_review");
    expect(e.scheduledMin).toBe(0);
    expect(rule(e, "validity")?.passed).toBe(false);
  });

  it("an open shift is in progress until the missing clock-off threshold, then incomplete", () => {
    expect(evaluate([shift("09:00", null)], NINE_TO_FIVE, DEFAULT_ATTENDANCE_RULES, t("19:00")).status).toBe("in_progress");
    expect(evaluate([shift("09:00", null)], NINE_TO_FIVE, DEFAULT_ATTENDANCE_RULES, t("19:01")).status).toBe("incomplete");
    // No schedule: 14 h after clock-on.
    expect(evaluate([shift("09:00", null)], [], DEFAULT_ATTENDANCE_RULES, t("23:00")).status).toBe("in_progress");
    expect(evaluate([shift("09:00", null)], [], DEFAULT_ATTENDANCE_RULES, t("23:01")).status).toBe("incomplete");
  });

  it("an open break keeps the day in progress", () => {
    const e = evaluate([shift("09:00", null, [["12:00", null]])], NINE_TO_FIVE, DEFAULT_ATTENDANCE_RULES, t("12:30"));
    expect(e).toMatchObject({ status: "in_progress", breakMin: 30, netMin: 180 });
  });

  it("two shifts 09-12 and 13-17 against windows 09-12 and 13-17 are approved, net 420", () => {
    const e = evaluate([shift("09:00", "12:00"), shift("13:00", "17:00")], [win("09:00", "12:00"), win("13:00", "17:00")]);
    expect(e).toMatchObject({ status: "approved", netMin: 420, scheduledMin: 420 });
  });

  it("rules 1 and 2 are per window: shifts 09-12 and 13-17 inside one 09-17 window are approved", () => {
    const e = evaluate([shift("09:00", "12:00"), shift("13:00", "17:00")]);
    expect(e).toMatchObject({ status: "approved", netMin: 420 });
    expect(rule(evaluate([shift("09:31", "12:00"), shift("13:00", "17:00")]), "clock_on")?.passed).toBe(false);
    expect(rule(evaluate([shift("09:00", "12:00"), shift("13:00", "17:31")]), "clock_off")?.passed).toBe(false);
  });

  it("a break spanning a gap passes; working inside the gap fails coverage", () => {
    const windows = [win("09:00", "12:00"), win("13:00", "17:00")];
    const spanning = evaluate([shift("09:00", "17:00", [["12:00", "13:00"]])], windows);
    expect(spanning.status).toBe("approved");
    const inGap = evaluate([shift("09:00", "17:00", [["12:00", "12:20"]])], windows);
    expect(rule(inGap, "coverage")?.passed).toBe(false);
    expect(inGap.status).toBe("pending_review");
  });

  it("a shift outside every window fails coverage", () => {
    expect(rule(evaluate([shift("19:00", "20:00")]), "coverage")?.passed).toBe(false);
  });

  it("overlapping or duplicate shifts and impossible breaks are incomplete", () => {
    expect(evaluate([shift("09:00", "13:00"), shift("12:00", "17:00")]).status).toBe("incomplete");
    expect(evaluate([shift("09:00", "17:00"), shift("09:00", "17:00")]).status).toBe("incomplete");
    expect(evaluate([shift("09:00", "17:00", [["16:00", "18:00"]])]).status).toBe("incomplete");
    expect(evaluate([shift("09:00", "17:00", [["12:00", null]])]).status).toBe("incomplete");
  });

  it("an outstanding explanation blocks auto-approval", () => {
    const s = { ...shift("09:00", "17:00"), explanationOutstanding: true };
    const e = evaluate([s]);
    expect(e.status).toBe("pending_review");
    expect(e.ruleResults).toContainEqual({ rule: "validity", passed: false, detail: "explanation outstanding" });
  });
});

describe("evaluateDay (Review Focus: overnight and Melbourne DST)", () => {
  const MEL = "Australia/Melbourne";
  const mel = (date: string, time: string) => zonedTimeToUtc(date, time, MEL);
  const melShift = (a: Date, b: Date) => ({ clockOnAt: a, clockOffAt: b, breaks: [], explanationOutstanding: false });

  it("an overnight 22:00-06:00 shift against an overnight window is approved", () => {
    const [a, b] = [mel("2026-12-01", "22:00"), mel("2026-12-02", "06:00")];
    const e = evaluate([melShift(a, b)], [{ startsAt: a, endsAt: b }], DEFAULT_ATTENDANCE_RULES, mel("2026-12-02", "08:00"));
    expect(e).toMatchObject({ status: "approved", netMin: 480, scheduledMin: 480 });
  });

  it("a 09:00-17:00 Melbourne window on both DST change days is 8 h and approves", () => {
    for (const date of ["2026-10-04", "2026-04-05"]) {
      const [a, b] = [mel(date, "09:00"), mel(date, "17:00")];
      const e = evaluate([melShift(a, b)], [{ startsAt: a, endsAt: b }], DEFAULT_ATTENDANCE_RULES, mel(date, "23:00"));
      expect(e).toMatchObject({ status: "approved", netMin: 480, scheduledMin: 480 });
    }
  });

  it("an overnight shift across the DST jump counts real elapsed time", () => {
    const [a, b] = [mel("2026-10-03", "22:00"), mel("2026-10-04", "06:00")];
    const e = evaluate([melShift(a, b)], [{ startsAt: a, endsAt: b }], DEFAULT_ATTENDANCE_RULES, mel("2026-10-04", "08:00"));
    expect(e).toMatchObject({ status: "approved", netMin: 420, scheduledMin: 420 });
  });
});

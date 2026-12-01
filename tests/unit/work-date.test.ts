import { describe, expect, it } from "vitest";
import { localInputToUtc } from "@/lib/requests/schema";
import { windowMinutes, workDateFor, zonedTimeToUtc } from "@/lib/time/work-date";

const MEL = "Australia/Melbourne";
const win = (date: string, a: string, b: string) => ({
  startsAt: zonedTimeToUtc(date, a, MEL),
  endsAt: zonedTimeToUtc(date, b, MEL),
});

describe("work-date helpers", () => {
  it("workDateFor uses the reporting zone", () => {
    expect(workDateFor(new Date("2026-11-30T18:30:00Z"), "Asia/Dhaka")).toBe("2026-12-01");
    expect(workDateFor(new Date("2026-11-30T18:30:00Z"), MEL)).toBe("2026-12-01");
    expect(workDateFor(new Date("2026-11-30T12:00:00Z"), "Asia/Dhaka")).toBe("2026-11-30");
  });
  it("Melbourne DST start (2026-10-04) is still 8 hours", () => {
    const w = win("2026-10-04", "09:00", "17:00");
    expect(w.startsAt.toISOString()).toBe("2026-10-03T22:00:00.000Z");
    expect(w.endsAt.toISOString()).toBe("2026-10-04T06:00:00.000Z");
    expect(windowMinutes([w])).toBe(480);
  });
  it("Melbourne DST end (2026-04-05) is still 8 hours", () => {
    expect(windowMinutes([win("2026-04-05", "09:00", "17:00")])).toBe(480);
  });
  it("an overnight window across the change keeps real elapsed time", () => {
    // 2026-10-03 22:00 to 2026-10-04 06:00 Melbourne spans the 02:00 -> 03:00 jump: 7 real hours.
    const w = { startsAt: zonedTimeToUtc("2026-10-03", "22:00", MEL), endsAt: zonedTimeToUtc("2026-10-04", "06:00", MEL) };
    expect(windowMinutes([w])).toBe(420);
  });
  it("an overnight window across the DST end keeps real elapsed time", () => {
    // 2026-04-04 22:00 to 2026-04-05 06:00 Melbourne repeats 02:00-03:00: 9 real hours.
    const w = { startsAt: zonedTimeToUtc("2026-04-04", "22:00", MEL), endsAt: zonedTimeToUtc("2026-04-05", "06:00", MEL) };
    expect(windowMinutes([w])).toBe(540);
  });
  it("merges overlapping windows", () => {
    expect(windowMinutes([win("2026-12-01", "09:00", "13:00"), win("2026-12-01", "12:00", "17:00")])).toBe(480);
    expect(windowMinutes([win("2026-12-01", "09:00", "17:00"), win("2026-12-01", "10:00", "11:00")])).toBe(480);
  });
});

describe("claimed request times", () => {
  it("reads a datetime-local value as Melbourne wall-clock time", () => {
    expect(localInputToUtc("2026-11-05T09:00", MEL)).toBe("2026-11-04T22:00:00.000Z"); // AEDT, UTC+11
    expect(localInputToUtc("2026-06-05T09:00", MEL)).toBe("2026-06-04T23:00:00.000Z"); // AEST, UTC+10
    expect(localInputToUtc("2026-11-05T09:00", "Asia/Dhaka")).toBe("2026-11-05T03:00:00.000Z");
    expect(localInputToUtc(undefined, MEL)).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import { attendanceRulesSchema, DEFAULT_ATTENDANCE_RULES, parseAttendanceRules } from "@/lib/attendance/rules-config";

describe("attendance rules", () => {
  it("rejects a negative tolerance", () => {
    expect(attendanceRulesSchema.safeParse({ clockOnToleranceMin: -1 }).success).toBe(false);
    expect(attendanceRulesSchema.safeParse({ missingClockOffNoScheduleHours: -1 }).success).toBe(false);
  });
  it("rejects minHours above maxHours", () => {
    expect(attendanceRulesSchema.safeParse({ absoluteRange: { minHours: 9, maxHours: 8 } }).success).toBe(false);
  });
  it("fills an empty config with the defaults", () => {
    expect(parseAttendanceRules({})).toEqual(DEFAULT_ATTENDANCE_RULES);
    expect(parseAttendanceRules(null)).toEqual(DEFAULT_ATTENDANCE_RULES);
  });
  it("has the planned defaults", () => {
    expect(DEFAULT_ATTENDANCE_RULES).toEqual({
      clockOnToleranceMin: 30,
      clockOffToleranceMin: 30,
      durationToleranceMin: 60,
      absoluteRange: { enabled: false, minHours: 5, maxHours: 10 },
      missingClockOffAfterFinishMin: 120,
      missingClockOffNoScheduleHours: 14,
    });
  });
  it("keeps stored values and fills the rest", () => {
    const r = parseAttendanceRules({ durationToleranceMin: 15, absoluteRange: { enabled: true } });
    expect(r.durationToleranceMin).toBe(15);
    expect(r.absoluteRange).toEqual({ enabled: true, minHours: 5, maxHours: 10 });
  });
});

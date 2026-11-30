import { describe, expect, it } from "vitest";
import { attendanceRulesSchema, DEFAULT_ATTENDANCE_RULES, parseAttendanceRules } from "@/lib/attendance/rules-config";

describe("attendance rules", () => {
  it("rejects a negative tolerance", () => {
    expect(attendanceRulesSchema.safeParse({ lateToleranceMinutes: -1 }).success).toBe(false);
  });
  it("rejects minHours above maxHours", () => {
    expect(attendanceRulesSchema.safeParse({ minHours: 9, maxHours: 8 }).success).toBe(false);
  });
  it("fills an empty config with the defaults", () => {
    expect(parseAttendanceRules({})).toEqual(DEFAULT_ATTENDANCE_RULES);
    expect(parseAttendanceRules(null)).toEqual(DEFAULT_ATTENDANCE_RULES);
  });
  it("keeps stored values and fills the rest", () => {
    expect(parseAttendanceRules({ minHours: 2 })).toEqual({ ...DEFAULT_ATTENDANCE_RULES, minHours: 2 });
  });
});

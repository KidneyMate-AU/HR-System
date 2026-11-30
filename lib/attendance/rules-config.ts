import { z } from "zod";

const minutes = z.number().int().min(0).max(1440);
const hours = z.number().min(0).max(24);

export const DEFAULT_ATTENDANCE_RULES = {
  lateToleranceMinutes: 10,
  earlyLeaveToleranceMinutes: 10,
  minHours: 4,
  maxHours: 12,
  autoCloseAfterHours: 14,
};

export const attendanceRulesSchema = z
  .object({
    lateToleranceMinutes: minutes.default(DEFAULT_ATTENDANCE_RULES.lateToleranceMinutes),
    earlyLeaveToleranceMinutes: minutes.default(DEFAULT_ATTENDANCE_RULES.earlyLeaveToleranceMinutes),
    minHours: hours.default(DEFAULT_ATTENDANCE_RULES.minHours),
    maxHours: hours.default(DEFAULT_ATTENDANCE_RULES.maxHours),
    autoCloseAfterHours: hours.default(DEFAULT_ATTENDANCE_RULES.autoCloseAfterHours),
  })
  .refine((v) => v.minHours <= v.maxHours, {
    path: ["minHours"],
    message: "Minimum hours can't exceed maximum hours.",
  });

export type AttendanceRules = z.output<typeof attendanceRulesSchema>;

/** Parses the stored jsonb, filling anything missing from the defaults. */
export function parseAttendanceRules(raw: unknown): AttendanceRules {
  const parsed = attendanceRulesSchema.safeParse(raw && typeof raw === "object" ? raw : {});
  return parsed.success ? parsed.data : { ...DEFAULT_ATTENDANCE_RULES };
}

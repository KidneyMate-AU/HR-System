import { z } from "zod";

export const DEFAULT_ATTENDANCE_RULES = {
  clockOnToleranceMin: 30,
  clockOffToleranceMin: 30,
  durationToleranceMin: 60,
  absoluteRange: { enabled: false, minHours: 5, maxHours: 10 },
  missingClockOffAfterFinishMin: 120,
  missingClockOffNoScheduleHours: 14,
};

const min = z.number().min(0);
const D = DEFAULT_ATTENDANCE_RULES;

export const attendanceRulesSchema = z.object({
  clockOnToleranceMin: min.default(D.clockOnToleranceMin),
  clockOffToleranceMin: min.default(D.clockOffToleranceMin),
  durationToleranceMin: min.default(D.durationToleranceMin),
  absoluteRange: z
    .object({
      enabled: z.boolean().default(D.absoluteRange.enabled),
      minHours: min.default(D.absoluteRange.minHours),
      maxHours: min.default(D.absoluteRange.maxHours),
    })
    .refine((v) => v.minHours <= v.maxHours, {
      path: ["minHours"],
      message: "Minimum hours can't exceed maximum hours.",
    })
    .default(D.absoluteRange),
  missingClockOffAfterFinishMin: min.default(D.missingClockOffAfterFinishMin),
  missingClockOffNoScheduleHours: min.default(D.missingClockOffNoScheduleHours),
});

export type AttendanceRules = z.output<typeof attendanceRulesSchema>;

/** Parses the stored jsonb, filling anything missing from the defaults. */
export function parseAttendanceRules(raw: unknown): AttendanceRules {
  const parsed = attendanceRulesSchema.safeParse(raw && typeof raw === "object" ? raw : {});
  return parsed.success ? parsed.data : structuredClone(DEFAULT_ATTENDANCE_RULES);
}

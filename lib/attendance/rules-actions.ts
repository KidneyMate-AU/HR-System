"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { attendanceRulesSchema } from "@/lib/attendance/rules-config";
import { createServerSupabase } from "@/lib/supabase/server";
import { fieldErrorsOf } from "@/lib/validation";

const NUMBERS = [
  "clockOnToleranceMin",
  "clockOffToleranceMin",
  "durationToleranceMin",
  "missingClockOffAfterFinishMin",
  "missingClockOffNoScheduleHours",
];

const num = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === "string" && v.trim() !== "" ? Number(v) : undefined;
};

export async function updateAttendanceRules(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  await requireAdmin();
  const raw = {
    ...Object.fromEntries(NUMBERS.map((k) => [k, num(form, k)])),
    absoluteRange: {
      enabled: form.get("absoluteEnabled") === "true",
      minHours: num(form, "absoluteMinHours"),
      maxHours: num(form, "absoluteMaxHours"),
    },
  };
  const parsed = attendanceRulesSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("org_settings")
    .update({ attendance_rules: parsed.data })
    .eq("id", true)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "Something went wrong. Please try again." };
  revalidatePath("/admin", "layout");
  return { ok: true };
}

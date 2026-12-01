"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { evaluateWorkday } from "@/lib/attendance/evaluate";
import { requireEmployee } from "@/lib/auth/guards";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

const GENERIC_ERROR = "Something went wrong. Please try again.";

export type PunchState = { state: "working" | "on_break" | "off"; shiftId: string; explanationRequired: "clock_on" | "clock_off" | null; workDate: string | null };
export type PunchResult = ({ ok: true } & PunchState) | { ok: false; error: string };

const punchSchema = z.object({
  action: z.enum(["clock_on", "start_break", "end_break", "clock_off"]),
  key: z.string().min(1).max(200),
  endOpenBreak: z.boolean().optional(),
});

// Cron re-evaluates later, so a failed evaluation never fails the punch.
async function evaluateQuietly(employeeId: string, shiftId: string): Promise<string | null> {
  try {
    const admin = createAdminSupabase();
    const { data } = await admin.from("shifts").select("work_date").eq("id", shiftId).maybeSingle();
    if (data) await evaluateWorkday(admin, employeeId, data.work_date);
    return data?.work_date ?? null;
  } catch (e) {
    console.error("evaluateWorkday after punch failed", e);
    return null;
  }
}

/** The idempotency key comes from the client, once per button press, and is reused on retries. */
export async function punch(input: unknown): Promise<PunchResult> {
  const user = await requireEmployee();
  const parsed = punchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: GENERIC_ERROR };
  const { action, key, endOpenBreak } = parsed.data;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("attendance_punch", { p_action: action, p_key: key, p_end_open_break: endOpenBreak ?? false });
  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    console.error("attendance_punch failed", error);
    return { ok: false, error: error?.code === "55000" ? "That is no longer possible. The page has been refreshed." : GENERIC_ERROR };
  }
  const r = data as { state: PunchState["state"]; shiftId: string; explanationRequired?: PunchState["explanationRequired"] };
  const workDate = action === "clock_off" ? await evaluateQuietly(user.id, r.shiftId) : null;
  revalidatePath("/staff", "layout");
  return { ok: true, state: r.state, shiftId: r.shiftId, explanationRequired: r.explanationRequired ?? null, workDate };
}

const explainSchema = z.object({
  shiftId: z.string().uuid(),
  kind: z.enum(["clock_on", "clock_off"]),
  text: z.string().trim().min(1, "Enter a reason.").max(1000, "Keep the reason under 1000 characters."),
});

export async function explain(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireEmployee();
  const parsed = explainSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the reason." };
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("attendance_explain", { p_shift_id: parsed.data.shiftId, p_kind: parsed.data.kind, p_text: parsed.data.text });
  if (error) {
    console.error("attendance_explain failed", error);
    return { ok: false, error: error.code === "55000" ? "This day is already approved, so it can't be changed." : GENERIC_ERROR };
  }
  await evaluateQuietly(user.id, parsed.data.shiftId);
  revalidatePath("/staff", "layout");
  revalidatePath("/admin", "layout");
  return { ok: true };
}

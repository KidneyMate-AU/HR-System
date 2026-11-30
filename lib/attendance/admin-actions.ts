"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { attendanceReviewed } from "@/lib/notifications/events";
import { createServerSupabase } from "@/lib/supabase/server";

const GENERIC_ERROR = "Something went wrong. Please try again.";
// Codes whose RPC message is written for the admin (future time, short reason, already decided, overlap).
const SHOWN = new Set(["22023", "55000", "P0001", "P0002"]);

function fail(what: string, error: { code?: string; message: string }): ActionResult {
  console.error(`${what} failed`, error);
  if (error.code === "23514") return { ok: false, error: "That change isn't valid for this shift." };
  if (error.code === "23P01") return { ok: false, error: "That time overlaps another punch." };
  return { ok: false, error: error.code && SHOWN.has(error.code) ? error.message : GENERIC_ERROR };
}

const day = { employeeId: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) };
const text = z.string().trim().min(1, "Enter a reason.").max(1000);
const schemas = {
  approve: z.object(day),
  reject: z.object({ ...day, reason: text }),
  request: z.object({ ...day, reason: text }),
  correct: z.object({
    kind: z.enum(["shift", "break"]), id: z.string().uuid(),
    field: z.enum(["clock_on_at", "clock_off_at", "start_at", "end_at"]),
    value: z.string().datetime(), reason: z.string().trim().min(5, "Give a reason (5–500 characters).").max(500, "Give a reason (5–500 characters)."),
  }).refine((v) => (v.kind === "shift") === v.field.startsWith("clock"), { message: "Choose what to correct." }),
};

async function run<S extends keyof typeof schemas>(
  name: S, input: unknown, call: (v: z.infer<(typeof schemas)[S]>, rpc: Awaited<ReturnType<typeof createServerSupabase>>["rpc"]) => PromiseLike<{ error: { code?: string; message: string } | null }>,
): Promise<ActionResult> {
  await requireAdmin();
  const parsed = schemas[name].safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details." };
  const supabase = await createServerSupabase();
  const { error } = await call(parsed.data as z.infer<(typeof schemas)[S]>, supabase.rpc.bind(supabase));
  if (error) return fail(name, error);
  revalidatePath("/admin", "layout");
  return { ok: true };
}

export async function approveDay(input: unknown): Promise<ActionResult> {
  return run("approve", input, (v, rpc) => rpc("approve_attendance_day", { p_employee: v.employeeId, p_date: v.date }));
}
export async function rejectDay(input: unknown): Promise<ActionResult> {
  const res = await run("reject", input, (v, rpc) => rpc("reject_attendance_day", { p_employee: v.employeeId, p_date: v.date, p_reason: v.reason }));
  if (res.ok) await attendanceReviewed((input as { employeeId: string }).employeeId, (input as { date: string }).date, "rejected");
  return res;
}
export async function requestCorrection(input: unknown): Promise<ActionResult> {
  const res = await run("request", input, (v, rpc) => rpc("request_attendance_correction", { p_employee: v.employeeId, p_date: v.date, p_note: v.reason }));
  if (res.ok) await attendanceReviewed((input as { employeeId: string }).employeeId, (input as { date: string }).date, "correction_requested");
  return res;
}
export async function correctPunch(input: unknown): Promise<ActionResult> {
  return run("correct", input, (v, rpc) => v.kind === "shift"
    ? rpc("attendance_correct", { p_shift_id: v.id, p_field: v.field, p_value: v.value, p_reason: v.reason })
    : rpc("attendance_correct_break", { p_break_id: v.id, p_field: v.field, p_value: v.value, p_reason: v.reason }));
}

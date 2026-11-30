"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { availabilityDecided, availabilityRequested, availabilitySubmitted } from "@/lib/notifications/events";
import { availabilitySchema, toRpcWindows } from "@/lib/availability/schema";
import { createServerSupabase } from "@/lib/supabase/server";
import { isSupportedTimeZone } from "@/lib/time/zones";

const GENERIC_ERROR = "Something went wrong. Please try again.";

/** Staff: a new submission (also how a change request is made: same period, new submission). */
export async function submitAvailability(input: unknown): Promise<ActionResult> {
  await requireEmployee();
  const parsed = availabilitySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the availability." };
  const v = parsed.data;
  const supabase = await createServerSupabase();
  const { data: org } = await supabase.from("org_settings").select("reporting_tz").maybeSingle();
  const reportingTz = isSupportedTimeZone(org?.reporting_tz) ? org.reporting_tz : "Australia/Melbourne";
  const windows = toRpcWindows(v, reportingTz);
  if (windows.some((w) => w.work_date < v.periodStart || w.work_date > v.periodEnd)) {
    return { ok: false, error: `A window falls outside the period once converted to ${reportingTz}. Move it earlier or later.` };
  }
  const { data: submissionId, error } = await supabase.rpc("submit_availability", {
    p_period_start: v.periodStart, p_period_end: v.periodEnd, p_entry_tz: v.entryTz,
    p_windows: windows, p_request_id: v.requestId as string,
  });
  if (error) {
    console.error("submit_availability failed", error);
    return { ok: false, error: GENERIC_ERROR };
  }
  if (submissionId) await availabilitySubmitted(submissionId);
  revalidatePath("/staff", "layout");
  revalidatePath("/admin", "layout");
  return { ok: true };
}

const reviewSchema = z.object({
  id: z.string().uuid(),
  decision: z.enum(["approved", "rejected", "changes_requested"]),
  reason: z.string().trim().max(1000),
}).refine((v) => v.decision === "approved" || v.reason.length > 0, { message: "Enter a reason.", path: ["reason"] });

export async function reviewAvailability(input: unknown): Promise<ActionResult> {
  await requireAdmin();
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the review." };
  const { id, decision, reason } = parsed.data;
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("review_availability", { p_submission_id: id, p_decision: decision, p_reason: reason });
  if (error) {
    console.error("review_availability failed", error);
    return { ok: false, error: GENERIC_ERROR };
  }
  await availabilityDecided(id, decision);
  revalidatePath("/staff", "layout");
  revalidatePath("/admin", "layout");
  return { ok: true };
}

const requestSchema = z.object({
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a start date."),
  message: z.string().trim().max(500).optional(),
});

/** Admin: ask for a 14-day period. Every active employee is notified. */
export async function requestAvailability(input: unknown): Promise<ActionResult> {
  await requireAdmin();
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the request." };
  const start = new Date(`${parsed.data.periodStart}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return { ok: false, error: "Choose a start date." };
  const end = new Date(start.getTime() + 13 * 86400000).toISOString().slice(0, 10);
  const supabase = await createServerSupabase();
  const { data: created, error } = await supabase.from("availability_requests")
    .insert({ period_start: parsed.data.periodStart, period_end: end, message: parsed.data.message || null }).select("id").single();
  if (error) {
    console.error("availability request failed", error);
    return { ok: false, error: GENERIC_ERROR };
  }
  await availabilityRequested(created.id);
  revalidatePath("/staff", "layout");
  revalidatePath("/admin", "layout");
  return { ok: true };
}

import "server-only";
import { notifyUser } from "@/lib/notifications/notify";
import { createAdminSupabase } from "@/lib/supabase/admin";

type Note = { kind: string; title: string; link: string; dedupeKey: string };

/** Sends one notification per user. A failure is logged and never fails the caller's action. */
export async function notifyEach(userIds: string[], n: Note): Promise<void> {
  try {
    await Promise.all(userIds.map((id) => notifyUser(id, n)));
  } catch (e) {
    console.error(`Could not send ${n.kind} notifications:`, e);
  }
}

/** Every active admin's user id: the one lookup for admin notifications (empty if it can't be read). */
export async function activeAdminIds(): Promise<string[]> {
  const { data, error } = await createAdminSupabase().from("app_users").select("id").eq("role", "admin").eq("status", "active");
  if (error) console.error("Could not load admins for notifications:", error.message);
  return (data ?? []).map((u) => u.id);
}

export async function activeEmployeeIds(): Promise<string[]> {
  const { data } = await createAdminSupabase().from("app_users").select("id").eq("role", "employee").eq("status", "active");
  return (data ?? []).map((u) => u.id);
}

// Titles hold no explanations or reasons; links are internal paths.
export const availabilityRequested = async (requestId: string) =>
  notifyEach(await activeEmployeeIds(), { kind: "availability_request", title: "Availability requested", link: "/availability", dedupeKey: `availability-request:${requestId}` });

export const availabilitySubmitted = async (submissionId: string) =>
  notifyEach(await activeAdminIds(), { kind: "availability_submitted", title: "Availability submitted", link: "/availability", dedupeKey: `availability-submitted:${submissionId}` });

const DECISION_TITLE = { approved: "Availability approved", rejected: "Availability rejected", changes_requested: "Availability changes requested" } as const;
export async function availabilityDecided(submissionId: string, decision: keyof typeof DECISION_TITLE) {
  const { data } = await createAdminSupabase().from("availability_submissions").select("employee_id").eq("id", submissionId).maybeSingle();
  if (data) await notifyEach([data.employee_id], { kind: "availability_decision", title: DECISION_TITLE[decision], link: "/availability", dedupeKey: `availability-decision:${submissionId}` });
}

/** Keyed by the version the review created, so a second review of the same day notifies again. */
export async function attendanceReviewed(employeeId: string, date: string, status: "rejected" | "correction_requested") {
  const { data } = await createAdminSupabase().from("attendance_days").select("current_version_id")
    .eq("employee_id", employeeId).eq("work_date", date).maybeSingle();
  await notifyEach([employeeId], {
    kind: `attendance_${status}`,
    title: status === "rejected" ? `Attendance rejected for ${date}` : `Correction requested for ${date}`,
    link: "/attendance",
    dedupeKey: `attendance:${employeeId}:${date}:${status}:${data?.current_version_id ?? "none"}`,
  });
}

"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { getDriveContext } from "@/lib/drive/connect";
import { syncWorkUpdate } from "@/lib/drive/sync";
import { notifyUser } from "@/lib/notifications/notify";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { finalizeAttachment, prepareAttachment } from "./attachments";
import { parseLinks } from "./links";

const ERR = "Something went wrong. Please try again.";
const saveSchema = z.object({
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  summary: z.string().max(10000),
  links: z.unknown(),
  submit: z.boolean(),
  /** Omitted when the picker is untouched: the saved links are kept. */
  taskIds: z.array(z.uuid()).max(20).optional(),
});

/** Marks the update queued and syncs after the response, but only when Drive is set up. */
async function queueSync(id: string): Promise<void> {
  const ctx = await getDriveContext().catch(() => null);
  if (!ctx) return;
  await createAdminSupabase().from("work_updates").update({ drive_status: "queued" }).eq("id", id);
  after(() => syncWorkUpdate(id, { drive: ctx }));
}

export async function saveWorkUpdate(input: z.input<typeof saveSchema>): Promise<ActionResult & { id?: string }> {
  await requireEmployee();
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the date, summary and tasks (up to 20), then try again." };
  const links = parseLinks(parsed.data.links);
  if (!links.ok) return links;
  const { data, error } = await (await createServerSupabase()).rpc("save_work_update", {
    p_work_date: parsed.data.workDate,
    p_summary: parsed.data.summary,
    p_links: links.links,
    p_task_ids: parsed.data.taskIds && [...new Set(parsed.data.taskIds)],
    p_submit: parsed.data.submit,
  });
  if (error || !data) {
    if (error?.message.includes("task not available")) return { ok: false, error: "One of the chosen tasks isn't assigned to you." };
    if (error?.code === "22023") return { ok: false, error: "You can only update today, yesterday or a shift day." };
    if (error?.code === "42501") return { ok: false, error: "This update has been reviewed and can't be changed." };
    return { ok: false, error: ERR };
  }
  await queueSync(data).catch((e) => console.error("Could not queue the Drive sync:", (e as Error).message));
  revalidatePath("/", "layout");
  return { ok: true, id: data };
}

const fileSchema = z.object({
  workUpdateId: z.uuid(),
  mimeType: z.string().max(200),
  sizeBytes: z.number().int().nonnegative(),
  fileName: z.string().min(1).max(255),
});

export async function prepareWorkUpdateAttachment(input: z.input<typeof fileSchema>) {
  const user = await requireEmployee();
  const parsed = fileSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: ERR };
  return prepareAttachment(createAdminSupabase(), user.id, parsed.data);
}

export async function finalizeWorkUpdateAttachment(pendingId: string): Promise<ActionResult> {
  const user = await requireEmployee();
  if (typeof pendingId !== "string" || pendingId.length > 4096) return { ok: false, error: ERR };
  const res = await finalizeAttachment(createAdminSupabase(), user.id, pendingId);
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

export async function reviewWorkUpdate(id: string, decision: "reviewed" | "changes_requested", note: string): Promise<ActionResult> {
  await requireAdmin();
  if (!z.uuid().safeParse(id).success || !["reviewed", "changes_requested"].includes(decision)) return { ok: false, error: ERR };
  const text = String(note ?? "").trim().slice(0, 2000);
  if (decision === "changes_requested" && !text) return { ok: false, error: "Add a note saying what to change." };
  const { error } = await (await createServerSupabase()).rpc("review_work_update", {
    p_id: id,
    p_decision: decision,
    p_note: text,
  });
  if (error) return { ok: false, error: "That update can't be reviewed right now." };
  if (decision === "changes_requested") {
    const { data: wu } = await createAdminSupabase().from("work_updates").select("employee_id, work_date, reviewed_at").eq("id", id).single();
    if (wu) {
      await notifyUser(wu.employee_id, {
        kind: "work_update_changes",
        title: `Changes requested on your ${wu.work_date} work update`,
        link: `/work-updates?date=${wu.work_date}`,
        dedupeKey: `wu-changes:${id}:${wu.reviewed_at}`,
      }).catch((e) => console.error("Could not notify:", (e as Error).message));
    }
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function retryDriveSync(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!z.uuid().safeParse(id).success) return { ok: false, error: ERR };
  const db = createAdminSupabase();
  await db
    .from("drive_sync_jobs")
    .update({ status: "queued", attempts: 0, next_attempt_at: new Date().toISOString(), last_error_code: null })
    .eq("work_update_id", id);
  const result = await syncWorkUpdate(id);
  revalidatePath("/", "layout");
  return result === "synced" ? { ok: true } : { ok: false, error: result === "not_configured" ? "Google Drive isn't connected." : "Drive sync failed again. It will keep retrying." };
}

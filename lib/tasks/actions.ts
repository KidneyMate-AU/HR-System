"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { getCurrentAppUser, requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { signPending, verifyPending } from "@/lib/documents/pending";
import { notifyUser } from "@/lib/notifications/notify";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { fieldErrorsOf } from "@/lib/validation";
import {
  EMPLOYEE_STATUSES,
  taskFileExtension,
  TASK_BUCKET,
  taskSchema,
  TASK_STATUSES,
  validateTaskFile,
  type TaskInput,
} from "./schema";

const GENERIC = "Something went wrong. Please try again.";
const fail = (error = GENERIC): ActionResult => ({ ok: false, error });
const uuid = z.uuid();

/** The signed-in user through their portal's guard (MFA included for admins). */
async function actor() {
  const u = await getCurrentAppUser();
  if (!u) return null;
  return u.role === "admin" ? await requireAdmin() : await requireEmployee();
}

/** Notifies one employee, or every active member of a department. Failures never fail the action. */
async function notifyAssignees(taskId: string, title: string, row: { employee: string | null; department: string | null }) {
  try {
    const db = createAdminSupabase();
    let ids: string[] = [];
    if (row.employee) ids = [row.employee];
    else if (row.department) {
      const { data } = await db
        .from("employees")
        .select("id, app_users!inner(status)")
        .eq("department_id", row.department)
        .eq("app_users.status", "active");
      ids = (data ?? []).map((e) => e.id);
    }
    const key = row.employee ?? row.department;
    await Promise.all(
      ids.map((id) =>
        notifyUser(id, { kind: "task_assigned", title: `New task: ${title}`.slice(0, 160), link: "/tasks", dedupeKey: `task:${taskId}:assigned:${key}` }),
      ),
    );
  } catch (e) {
    console.error("Could not send task notifications:", e);
  }
}

function assigneeColumns(input: { assigneeKind: "employee" | "department"; assigneeId: string }) {
  return {
    assignee_employee_id: input.assigneeKind === "employee" ? input.assigneeId : null,
    assignee_department_id: input.assigneeKind === "department" ? input.assigneeId : null,
  };
}

export async function saveTask(id: string | null, input: TaskInput): Promise<ActionResult & { id?: string }> {
  const admin = await requireAdmin();
  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  if (id !== null && !uuid.safeParse(id).success) return fail();
  const t = parsed.data;
  const cols = {
    title: t.title,
    description: t.description,
    priority: t.priority,
    start_date: t.startDate ?? null,
    due_date: t.dueDate ?? null,
    ...assigneeColumns(t),
  };
  const db = await createServerSupabase();
  if (id === null) {
    const { data, error } = await db.from("tasks").insert({ ...cols, created_by: admin.id }).select("id").single();
    if (error || !data) return fail();
    await notifyAssignees(data.id, t.title, { employee: cols.assignee_employee_id, department: cols.assignee_department_id });
    revalidatePath("/", "layout");
    return { ok: true, id: data.id };
  }
  const { data, error } = await db.from("tasks").update(cols).eq("id", id).select("id").maybeSingle();
  if (error || !data) return fail();
  await notifyAssignees(id, t.title, { employee: cols.assignee_employee_id, department: cols.assignee_department_id });
  revalidatePath("/", "layout");
  return { ok: true, id };
}

/** Employees: in_progress/blocked/submitted. Admins: any status; sending work back needs a comment (enforced in SQL). */
export async function setTaskStatus(taskId: string, status: string, comment?: string): Promise<ActionResult> {
  const user = await actor();
  if (!user || !uuid.safeParse(taskId).success || !TASK_STATUSES.includes(status as never)) return fail();
  if (user.role === "employee" && !EMPLOYEE_STATUSES.includes(status as never)) return fail();
  const db = await createServerSupabase();
  const { error } = await db.rpc("set_task_status", { p_task: taskId, p_status: status as never, p_comment: comment?.slice(0, 4000) ?? undefined as never });
  if (error) return fail(error.code === "22023" ? "Add a comment when sending a task back." : GENERIC);
  if (status === "submitted") {
    try {
      const { data: task } = await db.from("tasks").select("title").eq("id", taskId).maybeSingle();
      const { data: admins } = await createAdminSupabase().from("app_users").select("id").eq("role", "admin").eq("status", "active");
      await Promise.all(
        (admins ?? []).map((a) =>
          notifyUser(a.id, { kind: "task_submitted", title: `Task submitted: ${task?.title ?? ""}`.slice(0, 160), link: "/tasks", dedupeKey: `task:${taskId}:submitted:${Date.now()}` }),
        ),
      );
    } catch (e) {
      console.error("Could not notify admins:", e);
    }
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function addTaskComment(taskId: string, body: string): Promise<ActionResult> {
  const user = await actor();
  const text = typeof body === "string" ? body.trim() : "";
  if (!user || !uuid.safeParse(taskId).success || text.length < 1 || text.length > 4000) return fail("Enter a comment of up to 4,000 characters.");
  const { error } = await (await createServerSupabase()).rpc("add_task_comment", { p_task: taskId, p_body: text });
  if (error) return fail();
  revalidatePath("/", "layout");
  return { ok: true };
}

type Prepared = ActionResult & { uploadUrl?: string; pendingId?: string };

/** Same prepare/finalize flow as documents: signed upload URL plus an HMAC pendingId. */
export async function prepareTaskAttachment(input: { taskId: string; fileName: string; mimeType: string; sizeBytes: number }): Promise<Prepared> {
  const user = await actor();
  if (!user || !uuid.safeParse(input.taskId).success || typeof input.fileName !== "string" || input.fileName.length > 255) return fail();
  const invalid = validateTaskFile(input);
  if (invalid) return fail(invalid);
  const { data: task } = await (await createServerSupabase()).from("tasks").select("id, status").eq("id", input.taskId).maybeSingle();
  if (!task || (user.role === "employee" && task.status === "completed")) return fail("You can't attach files to this task.");
  const path = `${input.taskId}/${crypto.randomUUID()}.${taskFileExtension(input.mimeType)}`;
  let pendingId: string;
  try {
    pendingId = signPending({
      kind: "task", path, employeeId: "", documentId: input.taskId, newDocument: false, versionNo: 0,
      type: "other", title: input.fileName, mimeType: input.mimeType, sizeBytes: input.sizeBytes, uploaderId: user.id,
    });
  } catch {
    return fail();
  }
  const { data, error } = await createAdminSupabase().storage.from(TASK_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return fail();
  return { ok: true, uploadUrl: data.signedUrl, pendingId };
}

export async function finalizeTaskAttachment(pendingId: string): Promise<ActionResult> {
  const user = await actor();
  const p = typeof pendingId === "string" && pendingId.length < 4096 ? verifyPending(pendingId) : null;
  if (!user || !p || p.kind !== "task" || p.uploaderId !== user.id) return fail("This upload has expired. Please try again.");
  // Re-check visibility through the caller's own client.
  const { data: task } = await (await createServerSupabase()).from("tasks").select("id").eq("id", p.documentId).maybeSingle();
  const admin = createAdminSupabase();
  const discard = () => admin.storage.from(TASK_BUCKET).remove([p.path]);
  if (!task) return fail("You can't attach files to this task.");
  const slash = p.path.lastIndexOf("/");
  const { data: objs } = await admin.storage.from(TASK_BUCKET).list(p.path.slice(0, slash), { search: p.path.slice(slash + 1), limit: 10 });
  const meta = (objs?.find((o) => o.name === p.path.slice(slash + 1))?.metadata ?? {}) as { size?: number; mimetype?: string };
  if (meta.size !== p.sizeBytes || meta.mimetype !== p.mimeType) {
    await discard();
    return fail("The upload didn't complete. Please try again.");
  }
  const { error } = await admin.from("task_attachments").insert({
    task_id: p.documentId, storage_path: p.path, file_name: p.title, mime_type: p.mimeType, size_bytes: p.sizeBytes, created_by: user.id,
  });
  if (error && error.code !== "23505") {
    await discard();
    return fail();
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** A short-lived download link. The attachment row is read through the caller's client, so RLS decides. */
export async function getTaskAttachmentUrl(attachmentId: string): Promise<ActionResult & { url?: string }> {
  const user = await actor();
  if (!user || !uuid.safeParse(attachmentId).success) return fail();
  const { data } = await (await createServerSupabase()).from("task_attachments").select("storage_path, file_name").eq("id", attachmentId).maybeSingle();
  if (!data) return fail("That file isn't available.");
  const { data: signed, error } = await createAdminSupabase().storage.from(TASK_BUCKET).createSignedUrl(data.storage_path, 60, { download: data.file_name });
  if (error || !signed) return fail();
  return { ok: true, url: signed.signedUrl };
}

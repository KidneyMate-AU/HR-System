"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/auth/actions";
import { getCurrentAppUser, requireAdmin, requireEmployee } from "@/lib/auth/guards";
import { signPending, verifyPending } from "@/lib/documents/pending";
import type { LinkDelivery } from "@/lib/employees/account-service";
import { notifyUser } from "@/lib/notifications/notify";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { taskFileExtension, validateTaskFile } from "@/lib/tasks/schema";
import { fieldErrorsOf } from "@/lib/validation";
import { localInputToUtc, messageSchema, REQUEST_BUCKET, requestSchema, type RequestInput } from "./schema";
import { approvePasswordReset } from "./service";

const GENERIC = "Something went wrong. Please try again.";
const fail = (error = GENERIC): ActionResult => ({ ok: false, error });
const uuid = z.uuid();

async function actor() {
  const u = await getCurrentAppUser();
  if (!u) return null;
  return u.role === "admin" ? await requireAdmin() : await requireEmployee();
}

/** Notification failures never fail the action. Titles carry no request content. */
async function notify(userIds: string[], kind: string, title: string, dedupeKey: string) {
  try {
    await Promise.all(userIds.map((id) => notifyUser(id, { kind, title, link: "/requests", dedupeKey })));
  } catch (e) {
    console.error("Could not send request notifications:", e);
  }
}
async function adminIds(): Promise<string[]> {
  const { data } = await createAdminSupabase().from("app_users").select("id").eq("role", "admin").eq("status", "active");
  return (data ?? []).map((a) => a.id);
}

export async function createRequest(input: RequestInput): Promise<ActionResult & { id?: string }> {
  const user = await requireEmployee();
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  const r = parsed.data;
  const { data, error } = await (await createServerSupabase()).rpc("create_request", {
    p_type: r.type, p_subject: r.subject, p_body: r.body,
    p_work_date: r.workDate, p_start: localInputToUtc(r.requestedStart, user.displayTz), p_end: localInputToUtc(r.requestedEnd, user.displayTz), p_claimed_minutes: r.claimedMinutes,
  });
  if (error || !data) return fail();
  await notify(await adminIds(), "request_new", "New employee request", `request:${data}:new`);
  revalidatePath("/", "layout");
  return { ok: true, id: data };
}

/** A reply from the owner (reopens the request) or an admin (awaiting the employee). */
export async function replyToRequest(requestId: string, body: string): Promise<ActionResult> {
  const user = await actor();
  const text = messageSchema.safeParse(body);
  if (!user || !uuid.safeParse(requestId).success || !text.success) return fail("Enter a message of up to 10,000 characters.");
  const db = await createServerSupabase();
  const { data: req } = await db.from("requests").select("employee_id").eq("id", requestId).maybeSingle();
  const { data: msgId, error } = await db.rpc("add_request_message", { p_request: requestId, p_body: text.data });
  if (error || !msgId || !req) return fail(error?.code === "22023" ? "This request is closed." : GENERIC);
  if (user.role === "admin") await notify([req.employee_id], "request_reply", "An admin replied to your request", `request:${requestId}:msg:${msgId}`);
  else await notify(await adminIds(), "request_reply", "An employee replied to a request", `request:${requestId}:msg:${msgId}`);
  revalidatePath("/", "layout");
  return { ok: true };
}

async function notifyResolved(requestId: string, status: string) {
  const { data: req } = await createAdminSupabase().from("requests").select("employee_id").eq("id", requestId).maybeSingle();
  if (req) await notify([req.employee_id], "request_resolved", `Your request was ${status}`, `request:${requestId}:${status}`);
}

export async function resolveRequest(requestId: string, status: "resolved" | "rejected", body: string): Promise<ActionResult> {
  await requireAdmin();
  const text = messageSchema.safeParse(body);
  if (!uuid.safeParse(requestId).success || (status !== "resolved" && status !== "rejected")) return fail();
  if (!text.success) return fail("Add a final message.");
  const { error } = await (await createServerSupabase()).rpc("resolve_request", { p_request: requestId, p_status: status, p_body: text.data });
  if (error) return fail(error.code === "22023" ? "This request is already closed." : GENERIC);
  await notifyResolved(requestId, status);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** "Approve and send reset link": issues the link through Phase 2, then resolves the request. */
export async function approveResetRequest(requestId: string): Promise<ActionResult & { delivery?: LinkDelivery }> {
  const admin = await requireAdmin();
  if (!uuid.safeParse(requestId).success) return fail();
  const res = await approvePasswordReset(await createServerSupabase(), createAdminSupabase(), requestId, admin.id);
  if (!res.ok) return fail(res.error);
  await notifyResolved(requestId, "resolved");
  revalidatePath("/", "layout");
  return { ok: true, delivery: res.delivery };
}

type Prepared = ActionResult & { uploadUrl?: string; pendingId?: string };

export async function prepareRequestAttachment(input: { requestId: string; fileName: string; mimeType: string; sizeBytes: number }): Promise<Prepared> {
  const user = await actor();
  if (!user || !uuid.safeParse(input.requestId).success || typeof input.fileName !== "string" || input.fileName.length > 255) return fail();
  const invalid = validateTaskFile(input);
  if (invalid) return fail(invalid);
  const { data: req } = await (await createServerSupabase()).from("requests").select("id, status").eq("id", input.requestId).maybeSingle();
  if (!req || req.status === "resolved" || req.status === "rejected") return fail("You can't attach files to this request.");
  const path = `${input.requestId}/${crypto.randomUUID()}.${taskFileExtension(input.mimeType)}`;
  let pendingId: string;
  try {
    pendingId = signPending({
      kind: "request", path, employeeId: "", documentId: input.requestId, newDocument: false, versionNo: 0,
      type: "other", title: input.fileName, mimeType: input.mimeType, sizeBytes: input.sizeBytes, uploaderId: user.id,
    });
  } catch {
    return fail();
  }
  const { data, error } = await createAdminSupabase().storage.from(REQUEST_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return fail();
  return { ok: true, uploadUrl: data.signedUrl, pendingId };
}

export async function finalizeRequestAttachment(pendingId: string): Promise<ActionResult> {
  const user = await actor();
  const p = typeof pendingId === "string" && pendingId.length < 4096 ? verifyPending(pendingId) : null;
  if (!user || !p || p.kind !== "request" || p.uploaderId !== user.id) return fail("This upload has expired. Please try again.");
  // Re-check visibility through the caller's own client.
  const { data: req } = await (await createServerSupabase()).from("requests").select("id").eq("id", p.documentId).maybeSingle();
  const admin = createAdminSupabase();
  const discard = () => admin.storage.from(REQUEST_BUCKET).remove([p.path]);
  if (!req) {
    await discard();
    return fail("You can't attach files to this request.");
  }
  const slash = p.path.lastIndexOf("/");
  const { data: objs } = await admin.storage.from(REQUEST_BUCKET).list(p.path.slice(0, slash), { search: p.path.slice(slash + 1), limit: 10 });
  const meta = (objs?.find((o) => o.name === p.path.slice(slash + 1))?.metadata ?? {}) as { size?: number; mimetype?: string };
  if (meta.size !== p.sizeBytes || meta.mimetype !== p.mimeType) {
    await discard();
    return fail("The upload didn't complete. Please try again.");
  }
  const { error } = await admin.from("request_attachments").insert({
    request_id: p.documentId, storage_path: p.path, file_name: p.title, mime_type: p.mimeType, size_bytes: p.sizeBytes, created_by: user.id,
  });
  if (error && error.code !== "23505") {
    await discard();
    return fail();
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function getRequestAttachmentUrl(attachmentId: string): Promise<ActionResult & { url?: string }> {
  const user = await actor();
  if (!user || !uuid.safeParse(attachmentId).success) return fail();
  const { data } = await (await createServerSupabase()).from("request_attachments").select("storage_path, file_name").eq("id", attachmentId).maybeSingle();
  if (!data) return fail("That file isn't available.");
  const { data: signed, error } = await createAdminSupabase().storage.from(REQUEST_BUCKET).createSignedUrl(data.storage_path, 60, { download: data.file_name });
  if (error || !signed) return fail();
  return { ok: true, url: signed.signedUrl };
}

import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/lib/auth/actions";
import type { Database } from "@/lib/database.types";
import { validateAttachmentClient as validateAttachment, ATTACHMENT_EXT } from "./rules";
import { getDriveContext } from "@/lib/drive/connect";
import { signPending, verifyPending } from "@/lib/documents/pending";

type Db = SupabaseClient<Database>;
export const STAGING_BUCKET = "work-update-staging";
const ERR = "Something went wrong. Please try again.";

/** Whether this employee owns an editable (not yet reviewed) work update. */
async function ownedEditable(db: Db, workUpdateId: string, userId: string): Promise<boolean> {
  const { data } = await db.from("work_updates").select("employee_id, status").eq("id", workUpdateId).maybeSingle();
  return !!data && data.employee_id === userId && data.status !== "reviewed";
}

export async function prepareAttachment(
  db: Db,
  userId: string,
  input: { workUpdateId: string; mimeType: string; sizeBytes: number; fileName: string },
): Promise<ActionResult & { uploadUrl?: string; pendingId?: string }> {
  const invalid = validateAttachment(input);
  if (invalid) return { ok: false, error: invalid };
  if (!(await ownedEditable(db, input.workUpdateId, userId))) return { ok: false, error: "You can't attach files to that update." };
  const ext = ATTACHMENT_EXT[input.mimeType]![0]!;
  const path = `${userId}/${input.workUpdateId}/${randomUUID()}.${ext}`;
  let pendingId: string;
  try {
    pendingId = signPending({
      kind: "work_update",
      path,
      employeeId: userId,
      documentId: input.workUpdateId,
      newDocument: false,
      versionNo: 0,
      type: "other",
      title: input.fileName.slice(0, 255),
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      uploaderId: userId,
    });
  } catch {
    return { ok: false, error: ERR };
  }
  const { data, error } = await db.storage.from(STAGING_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: ERR };
  return { ok: true, uploadUrl: data.signedUrl, pendingId };
}

export async function finalizeAttachment(db: Db, userId: string, pendingId: string): Promise<ActionResult> {
  const p = verifyPending(pendingId);
  if (!p || p.kind !== "work_update" || p.uploaderId !== userId) {
    return { ok: false, error: "This upload has expired. Please try again." };
  }
  const discard = () => db.storage.from(STAGING_BUCKET).remove([p.path]);
  if (!(await ownedEditable(db, p.documentId, userId))) {
    await discard();
    return { ok: false, error: "You can't attach files to that update." };
  }
  const slash = p.path.lastIndexOf("/");
  const { data: list } = await db.storage
    .from(STAGING_BUCKET)
    .list(p.path.slice(0, slash), { search: p.path.slice(slash + 1), limit: 10 });
  const meta = (list?.find((o) => o.name === p.path.slice(slash + 1))?.metadata ?? {}) as { size?: number; mimetype?: string };
  if (meta.size !== p.sizeBytes || meta.mimetype !== p.mimeType) {
    await discard();
    return { ok: false, error: "The upload didn't complete. Please try again." };
  }
  const { error } = await db.from("work_update_attachments").insert({
    work_update_id: p.documentId,
    storage_path: p.path,
    file_name: p.title,
    mime_type: p.mimeType,
    size_bytes: p.sizeBytes,
    created_by: userId,
  });
  if (error) {
    if (error.code !== "23505") await discard();
    return { ok: false, error: error.code === "23505" ? "This upload was already saved." : ERR };
  }
  await db
    .from("drive_sync_jobs")
    .upsert({ work_update_id: p.documentId, status: "queued", attempts: 0, next_attempt_at: new Date().toISOString(), last_error_code: null }, { onConflict: "work_update_id" });
  // Mark queued only when Drive is connected; otherwise the status stays not_configured.
  if (await getDriveContext().catch(() => null)) {
    await db.from("work_updates").update({ drive_status: "queued" }).eq("id", p.documentId);
  }
  return { ok: true };
}

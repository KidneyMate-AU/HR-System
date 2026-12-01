import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/lib/auth/actions";
import type { Database } from "@/lib/database.types";
import {
  avatarStoragePath,
  AVATAR_BUCKET,
  canonicalExtension,
  DOCUMENT_BUCKET,
  documentStoragePath,
  logoStoragePath,
  validateUpload,
} from "./rules";
import { signPending, verifyPending, type PendingUpload } from "./pending";

type Db = SupabaseClient<Database>;
type DocumentType = Database["public"]["Enums"]["document_type"];

export const GENERIC_ERROR = "Something went wrong. Please try again.";
const NOT_ALLOWED = "You can't upload that here.";
const INCOMPLETE = "The upload didn't complete. Please try again.";

/** The signed-in user performing an upload, as resolved by the guards. */
export type Actor = {
  id: string;
  role: "admin" | "employee";
  status: "invited" | "onboarding" | "active" | "suspended" | "archived";
};

export type PrepareInput =
  | {
      kind: "document";
      employeeId: string;
      documentId?: string;
      type: DocumentType;
      title: string;
      mimeType: string;
      sizeBytes: number;
      fileName: string;
    }
  | { kind: "avatar"; employeeId: string; mimeType: string; sizeBytes: number; fileName: string }
  | { kind: "logo"; mimeType: string; sizeBytes: number; fileName: string };

export type PrepareResult = ActionResult & { uploadUrl?: string; token?: string; path?: string; pendingId?: string };

const bucketOf = (kind: PendingUpload["kind"]) => (kind === "document" ? DOCUMENT_BUCKET : AVATAR_BUCKET);

/** Document types an employee may upload for themselves. */
const EMPLOYEE_UPLOAD_TYPES: readonly string[] = ["resume", "other", "signed_agreement", "compliance_evidence", "invoice", "reimbursement_receipt"];
const isEmployeeUploadType = (type: string | undefined): boolean =>
  type !== undefined && EMPLOYEE_UPLOAD_TYPES.includes(type);

/**
 * Whether the actor may add a file for this employee. Admins may for anyone; an employee only
 * for themselves, only a resume or other supporting document (or their own avatar), and only while onboarding or active.
 */
async function authorise(
  db: Db,
  actor: Actor,
  target: { kind: PendingUpload["kind"]; employeeId: string; type?: DocumentType; documentId?: string },
): Promise<string | null> {
  if (target.kind === "logo") return actor.role === "admin" && actor.status === "active" ? null : NOT_ALLOWED;
  if (actor.role === "employee") {
    if (actor.id !== target.employeeId) return NOT_ALLOWED;
    if (actor.status !== "onboarding" && actor.status !== "active") return NOT_ALLOWED;
    if (target.kind === "document" && !isEmployeeUploadType(target.type)) return NOT_ALLOWED;
  } else if (actor.status !== "active") {
    return NOT_ALLOWED;
  }
  const { data: emp, error } = await db.from("employees").select("id").eq("id", target.employeeId).maybeSingle();
  if (error) return GENERIC_ERROR;
  if (!emp) return "That employee doesn't exist.";
  return null;
}

/** Validates and authorises an upload, then issues a signed upload URL and an opaque pendingId. */
export async function prepareUpload(
  db: Db,
  actor: Actor,
  input: PrepareInput,
  now: number = Date.now(),
): Promise<PrepareResult> {
  const invalid = validateUpload(input, input.kind);
  if (invalid) return { ok: false, error: invalid };
  const ext = canonicalExtension(input.mimeType);
  if (!ext) return { ok: false, error: GENERIC_ERROR };

  const denied = await authorise(db, actor, { ...input, employeeId: "employeeId" in input ? input.employeeId : "" });
  if (denied) return { ok: false, error: denied };

  let pending: PendingUpload;
  if (input.kind === "logo") {
    pending = {
      kind: "logo",
      path: logoStoragePath(ext, now),
      employeeId: "",
      documentId: "",
      newDocument: false,
      versionNo: 0,
      type: "other",
      title: "",
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      uploaderId: actor.id,
    };
  } else if (input.kind === "avatar") {
    pending = {
      kind: "avatar",
      path: avatarStoragePath(input.employeeId, ext, now),
      employeeId: input.employeeId,
      documentId: "",
      newDocument: false,
      versionNo: 0,
      type: "other",
      title: "",
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      uploaderId: actor.id,
    };
  } else {
    const title = input.title.trim();
    if (title.length < 1 || title.length > 120) return { ok: false, error: "Enter a title of up to 120 characters." };
    let documentId = input.documentId;
    let type = input.type;
    let versionNo = 1;
    if (documentId) {
      const { data: doc, error } = await db
        .from("employee_documents")
        .select("id, employee_id, type, visible_to_employee, created_by")
        .eq("id", documentId)
        .maybeSingle();
      if (error) return { ok: false, error: GENERIC_ERROR };
      if (!doc || doc.employee_id !== input.employeeId) return { ok: false, error: NOT_ALLOWED };
      if (
        actor.role === "employee" &&
        (!isEmployeeUploadType(doc.type) ||
          !(doc.visible_to_employee || doc.created_by === actor.id) ||
          // Invoices and receipts are frozen evidence: a new file is a new document, never a new version.
          doc.type === "invoice" ||
          doc.type === "reimbursement_receipt")
      ) {
        return { ok: false, error: NOT_ALLOWED };
      }
      type = doc.type;
      const { data: last, error: vError } = await db
        .from("employee_document_versions")
        .select("version_no")
        .eq("document_id", documentId)
        .order("version_no", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (vError) return { ok: false, error: GENERIC_ERROR };
      versionNo = (last?.version_no ?? 0) + 1;
    }
    const newDocument = !documentId;
    documentId ??= randomUUID();
    pending = {
      kind: "document",
      path: documentStoragePath(input.employeeId, documentId, versionNo, ext),
      employeeId: input.employeeId,
      documentId,
      newDocument,
      versionNo,
      type,
      title,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      uploaderId: actor.id,
    };
  }

  let pendingId: string;
  try {
    pendingId = signPending(pending, now);
  } catch (e) {
    console.error("Upload signing is unavailable:", e);
    return { ok: false, error: GENERIC_ERROR };
  }
  const { data, error } = await db.storage.from(bucketOf(pending.kind)).createSignedUploadUrl(pending.path);
  if (error || !data) {
    console.error("Could not create a signed upload URL:", error);
    return { ok: false, error: GENERIC_ERROR };
  }
  return { ok: true, uploadUrl: data.signedUrl, token: data.token, path: pending.path, pendingId };
}

async function removeObject(db: Db, bucket: string, path: string): Promise<void> {
  const { error } = await db.storage.from(bucket).remove([path]);
  if (error) console.error(`Could not remove ${bucket}/${path}:`, error);
}

/** Removes an uploaded object unless a committed version row already points at it. */
async function discardObject(db: Db, pending: PendingUpload): Promise<void> {
  if (pending.kind === "document") {
    const { data } = await db
      .from("employee_document_versions")
      .select("id")
      .eq("storage_path", pending.path)
      .maybeSingle();
    if (data) return;
  }
  await removeObject(db, bucketOf(pending.kind), pending.path);
}

async function objectMatches(db: Db, pending: PendingUpload): Promise<boolean> {
  const slash = pending.path.lastIndexOf("/");
  const dir = pending.path.slice(0, slash);
  const name = pending.path.slice(slash + 1);
  const { data, error } = await db.storage.from(bucketOf(pending.kind)).list(dir, { search: name, limit: 10 });
  if (error) return false;
  const obj = data.find((o) => o.name === name);
  if (!obj) return false;
  const meta = (obj.metadata ?? {}) as { size?: number; mimetype?: string };
  return meta.size === pending.sizeBytes && meta.mimetype === pending.mimeType;
}

export type FinalizeResult = ActionResult & { documentId?: string; versionId?: string };

/**
 * Confirms the object landed as promised, then records it. The document row is created with no
 * current version, the version row is inserted, and the pointer is set last, which satisfies the
 * composite foreign key without a database function. Any failure removes what was created.
 */
export async function finalizeUpload(
  db: Db,
  actor: Actor,
  pendingId: string,
  now: number = Date.now(),
  options: { deferPointer?: boolean } = {},
): Promise<FinalizeResult> {
  const pending = verifyPending(pendingId, now);
  if (!pending || pending.kind === "work_update" || pending.kind === "task" || pending.kind === "request" || pending.uploaderId !== actor.id) return { ok: false, error: "This upload has expired. Please try again." };

  const denied = await authorise(db, actor, pending as typeof pending & { kind: "document" | "avatar" | "logo" });
  if (denied) return { ok: false, error: denied };

  if (pending.kind === "document") {
    const { data: existing } = await db
      .from("employee_document_versions")
      .select("id")
      .eq("storage_path", pending.path)
      .maybeSingle();
    if (existing) return { ok: false, error: "This upload was already saved." };
  }

  if (!(await objectMatches(db, pending))) {
    await discardObject(db, pending);
    return { ok: false, error: INCOMPLETE };
  }

  if (pending.kind === "logo") return finalizeLogo(db, pending);
  if (pending.kind === "avatar") return finalizeAvatar(db, pending);

  if (pending.newDocument) {
    const { error } = await db.from("employee_documents").insert({
      id: pending.documentId,
      employee_id: pending.employeeId,
      type: pending.type,
      title: pending.title,
      visible_to_employee: actor.role === "employee",
      created_by: actor.id,
      current_version_id: null,
    });
    if (error) {
      console.error("Could not create the document:", error);
      await discardObject(db, pending);
      return { ok: false, error: GENERIC_ERROR };
    }
  }

  const rollbackDocument = async () => {
    if (pending.newDocument) await db.from("employee_documents").delete().eq("id", pending.documentId);
  };

  const { data: version, error: vError } = await db
    .from("employee_document_versions")
    .insert({
      document_id: pending.documentId,
      version_no: pending.versionNo,
      storage_path: pending.path,
      mime_type: pending.mimeType,
      size_bytes: pending.sizeBytes,
      uploaded_by: actor.id,
    })
    .select("id")
    .single();
  if (vError || !version) {
    console.error("Could not record the version:", vError);
    await rollbackDocument();
    await discardObject(db, pending);
    return { ok: false, error: GENERIC_ERROR };
  }

  // The caller moves the pointer itself (offer letters do, once their own record exists).
  if (options.deferPointer) return { ok: true, documentId: pending.documentId, versionId: version.id };
  const { error: pError } = await db
    .from("employee_documents")
    .update({ current_version_id: version.id })
    .eq("id", pending.documentId);
  if (pError) {
    console.error("Could not set the current version:", pError);
    await db.from("employee_document_versions").delete().eq("id", version.id);
    await rollbackDocument();
    await discardObject(db, pending);
    return { ok: false, error: GENERIC_ERROR };
  }
  return { ok: true, documentId: pending.documentId, versionId: version.id };
}

async function finalizeLogo(db: Db, pending: PendingUpload): Promise<FinalizeResult> {
  const { data: before } = await db.from("org_settings").select("logo_path").eq("id", true).maybeSingle();
  const { data, error } = await db.from("org_settings").update({ logo_path: pending.path }).eq("id", true).select("id");
  if (error || !data?.length) {
    console.error("Could not save the logo:", error);
    await removeObject(db, AVATAR_BUCKET, pending.path);
    return { ok: false, error: GENERIC_ERROR };
  }
  if (before?.logo_path && before.logo_path !== pending.path) {
    await removeObject(db, AVATAR_BUCKET, before.logo_path);
  }
  return { ok: true };
}

async function finalizeAvatar(db: Db, pending: PendingUpload): Promise<FinalizeResult> {
  const { data: before } = await db.from("employees").select("avatar_path").eq("id", pending.employeeId).maybeSingle();
  const { error } = await db.from("employees").update({ avatar_path: pending.path }).eq("id", pending.employeeId);
  if (error) {
    console.error("Could not save the photo:", error);
    await removeObject(db, AVATAR_BUCKET, pending.path);
    return { ok: false, error: GENERIC_ERROR };
  }
  if (before?.avatar_path && before.avatar_path !== pending.path) {
    await removeObject(db, AVATAR_BUCKET, before.avatar_path);
  }
  return { ok: true };
}

export async function setVisibility(db: Db, documentId: string, visible: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: doc, error: readError } = await db.from("employee_documents").select("type").eq("id", documentId).maybeSingle();
  if (readError) {
    console.error("Could not read the document:", readError);
    return { ok: false, error: GENERIC_ERROR };
  }
  if (!doc) return { ok: false, error: "That document no longer exists." };
  if (doc.type === "offer_letter") return { ok: false, error: "Offer letters are shared by issuing the offer." };
  const { data, error } = await db
    .from("employee_documents")
    .update({ visible_to_employee: visible })
    .eq("id", documentId)
    .select("id");
  if (error) {
    console.error("Could not change visibility:", error);
    return { ok: false, error: GENERIC_ERROR };
  }
  if (data.length === 0) return { ok: false, error: "That document no longer exists." };
  return { ok: true };
}

export type ResolvedDownload = { storagePath: string; mimeType: string; fileName: string };

/**
 * Loads the version through the caller's own client, so RLS decides: null when the version
 * doesn't exist or isn't visible to them. Only then may a signed URL be issued.
 */
export async function resolveDownload(versionId: string, client: Db): Promise<ResolvedDownload | null> {
  const { data, error } = await client
    .from("employee_document_versions")
    .select("storage_path, mime_type, version_no, employee_documents!employee_document_versions_document_id_fkey(title)")
    .eq("id", versionId)
    .maybeSingle();
  if (error || !data) return null;
  const doc = Array.isArray(data.employee_documents) ? data.employee_documents[0] : data.employee_documents;
  const ext = data.storage_path.split(".").pop() ?? "";
  const base = (doc?.title ?? "document").replace(/[^\w .-]+/g, "_").trim() || "document";
  return { storagePath: data.storage_path, mimeType: data.mime_type, fileName: `${base} v${data.version_no}.${ext}` };
}

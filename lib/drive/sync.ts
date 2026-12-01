import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { backoffMs, MAX_ATTEMPTS } from "@/lib/outbox/backoff";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { buildFolderSegments, resolveFolder } from "./folders";
import { getDriveContext, type DriveContext } from "./connect";
import { DOCUMENT_BUCKET } from "@/lib/documents/rules";
import { notifyEach, activeAdminIds } from "@/lib/notifications/events";
import { buildFinanceFilename, buildFinancePath, type Destination, type FinanceMeta } from "./finance-paths";
import { restrictedFolderFor } from "./restricted";

type Db = SupabaseClient<Database>;
export type SyncDeps = { db?: Db; drive?: DriveContext | null };
export type SyncResult = "synced" | "failed" | "not_configured" | "skipped";

const STAGING = "work-update-staging";

function must(r: { error: { message: string } | null }): void {
  if (r.error) throw r.error;
}

const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export type RecordedHours = { minutes: number; approved: boolean };

/** The latest approved version's minutes if there is one, else the latest version's (versions newest first). */
export function pickRecordedHours(versions: { net_min: number | null; approved_at: string | null }[]): RecordedHours | null {
  const approved = versions.find((v) => v.approved_at && v.net_min !== null);
  const v = approved ?? versions.find((x) => x.net_min !== null);
  return v ? { minutes: v.net_min!, approved: !!approved } : null;
}

export function hoursLine(h: RecordedHours): string {
  return `- Recorded hours: ${Math.floor(h.minutes / 60)}h ${String(h.minutes % 60).padStart(2, "0")}m (${h.approved ? "approved" : "pending"})`;
}

/** Only name, department, date, summary, links and task titles go to Drive (never HR or attendance records). */
export function summaryMarkdown(u: {
  fullName: string;
  department: string;
  workDate: string;
  status: string;
  summary: string;
  links: string[];
  /** Titles of the linked tasks. */
  tasks?: string[];
  hours?: RecordedHours | null;
}): string {
  return [
    `# Work update: ${u.workDate}`,
    "",
    `- Name: ${u.fullName}`,
    `- Department: ${u.department}`,
    `- Work date: ${u.workDate}`,
    `- Status: ${u.status}`,
    ...(u.hours ? [hoursLine(u.hours)] : []),
    "",
    "## Summary",
    "",
    u.summary || "_No summary yet._",
    "",
    "## Links",
    "",
    ...(u.links.length ? u.links.map((l) => `- ${l}`) : ["_None_"]),
    "",
    "## Tasks",
    "",
    ...(u.tasks?.length ? u.tasks.map((t) => `- ${t}`) : ["_None_"]),
    "",
  ].join("\n");
}

/**
 * Pushes one work update to Drive. Never throws: a Drive problem is recorded on the update
 * and its job (back-off, then manual retry after 10 attempts); the update itself is already saved.
 */
export async function syncWorkUpdate(id: string, deps: SyncDeps = {}): Promise<SyncResult> {
  const db = deps.db ?? createAdminSupabase();
  try {
    const ctx = deps.drive === undefined ? await getDriveContext() : deps.drive;
    if (!ctx) {
      must(await db.from("work_updates").update({ drive_status: "not_configured" }).eq("id", id));
      return "not_configured";
    }
    // Claim the job: only one caller (after(), cron, retry) wins. A save re-queues by moving
    // next_attempt_at only, so it can't release a claim another sync holds.
    const { data: claimed, error: claimError } = await db.rpc("claim_drive_sync_job", { p_work_update: id });
    if (claimError) throw claimError;
    if (!claimed?.length) return "skipped";
    const { attempts: attemptsBefore, next_attempt_at: queuedAt } = claimed[0]!;

    try {
      const { data: u, error: readError } = await db
        .from("work_updates")
        .select(
          "id, employee_id, work_date, status, summary, links, drive_summary_file_id, employees(employee_code, app_users(full_name), departments(name)), work_update_attachments(id, storage_path, file_name, mime_type, drive_file_id), work_update_tasks(tasks(title))",
        )
        .eq("id", id)
        .maybeSingle();
      if (readError) throw readError;
      if (!u) return "skipped";
      must(await db.from("work_updates").update({ drive_status: "queued" }).eq("id", id).neq("drive_status", "synced"));

      const emp = one(u.employees);
      const fullName = one(emp?.app_users)?.full_name ?? "Unknown";
      const department = one(emp?.departments)?.name ?? "Unknown";
      const folderId = await resolveFolder(
        db,
        ctx.drive,
        ctx.rootFolderId,
        buildFolderSegments({ workDate: u.work_date, department, fullName, code: emp?.employee_code ?? "Unknown" }),
      );
      const { data: versions, error: vErr } = await db.from("attendance_day_versions").select("net_min, approved_at")
        .eq("employee_id", u.employee_id).eq("work_date", u.work_date).order("evaluated_at", { ascending: false });
      if (vErr) throw vErr;
      const md = summaryMarkdown({
        hours: pickRecordedHours(versions ?? []),
        fullName,
        department,
        workDate: u.work_date,
        status: u.status,
        summary: u.summary,
        links: (Array.isArray(u.links) ? u.links : []).filter((l): l is string => typeof l === "string"),
        tasks: u.work_update_tasks.flatMap((t) => one(t.tasks)?.title ?? []).sort(),
      });
      if (u.drive_summary_file_id) {
        await ctx.drive.updateFile(u.drive_summary_file_id, "text/markdown", md);
      } else {
        const fileId = await ctx.drive.createFile(folderId, "work-update.md", "text/markdown", md);
        // Persist at once, so a later failure retries as an update rather than a second file.
        must(await db.from("work_updates").update({ drive_summary_file_id: fileId, drive_folder_id: folderId }).eq("id", id));
      }

      for (const a of u.work_update_attachments) {
        if (!a.drive_file_id) {
          const { data: blob, error } = await db.storage.from(STAGING).download(a.storage_path);
          if (error || !blob) throw new Error("staging_read");
          const driveId = await ctx.drive.createFile(folderId, a.file_name, a.mime_type, Buffer.from(await blob.arrayBuffer()));
          must(await db.from("work_update_attachments").update({ drive_file_id: driveId }).eq("id", a.id));
        }
        // Reached only once drive_file_id is persisted; a failed removal just leaves a staged copy.
        await db.storage.from(STAGING).remove([a.storage_path]);
      }

      // Done only if nothing re-queued the job while it was claimed; otherwise it stays queued
      // (and due) so the newer text or file goes out on the next run.
      const { data: done, error: doneError } = await db
        .from("drive_sync_jobs")
        .update({ status: "done", last_error_code: null, claimed_until: null })
        .eq("work_update_id", id)
        .eq("next_attempt_at", queuedAt)
        .select("id");
      if (doneError) throw doneError;
      if (!done.length) must(await db.from("drive_sync_jobs").update({ claimed_until: null }).eq("work_update_id", id));
      must(await db.from("work_updates").update({ drive_status: done.length ? "synced" : "queued" }).eq("id", id));
      return done.length ? "synced" : "skipped";
    } catch (e) {
      const code = ((e as { code?: unknown }).code ?? (e as Error).message ?? "error").toString().slice(0, 60);
      const attempts = attemptsBefore + 1;
      must(
        await db
          .from("drive_sync_jobs")
          .update({
            attempts,
            last_error_code: code,
            status: attempts >= MAX_ATTEMPTS ? "failed" : "queued",
            next_attempt_at: new Date(Date.now() + backoffMs(attempts)).toISOString(),
            claimed_until: null,
          })
          .eq("work_update_id", id),
      );
      must(await db.from("work_updates").update({ drive_status: "failed" }).eq("id", id));
      return "failed";
    }
  } catch (e) {
    console.error("Drive sync could not record its outcome:", (e as Error).message);
    return "failed";
  }
}

/**
 * Queues a stored document version for a restricted Drive folder, only when that destination's folder is
 * verified. Otherwise no job exists and the document simply shows no Drive status (not_configured).
 * Never throws and never blocks the caller. Banking and identity records must never be passed here.
 */
export async function enqueueDocumentSync(
  documentVersionId: string,
  destination: Destination,
  meta: FinanceMeta,
  deps: { db?: Db } = {},
): Promise<"queued" | "not_configured" | "error"> {
  try {
    const db = deps.db ?? createAdminSupabase();
    if (!(await restrictedFolderFor(db, destination))) return "not_configured";
    const { error } = await db
      .from("drive_sync_jobs")
      .upsert({ document_version_id: documentVersionId, destination, meta }, { onConflict: "document_version_id", ignoreDuplicates: true });
    if (error) throw error;
    return "queued";
  } catch (e) {
    console.error("Could not queue the Drive sync:", (e as Error).message);
    return "error";
  }
}

type DocJob = { id: string; document_version_id: string; destination: string; meta: unknown };

/** Pushes one stored document to its restricted folder. Never throws; same claim, back-off and 10 attempts as work updates. */
export async function syncDocumentVersion(job: DocJob, deps: SyncDeps = {}): Promise<SyncResult> {
  const db = deps.db ?? createAdminSupabase();
  const destination = job.destination as Destination;
  try {
    const ctx = deps.drive === undefined ? await getDriveContext() : deps.drive;
    if (!ctx) return "not_configured";
    const { data: claimed, error: claimError } = await db.rpc("claim_drive_sync_job", { p_document_version: job.document_version_id });
    if (claimError) throw claimError;
    if (!claimed?.length) return "skipped";
    const { attempts: attemptsBefore, next_attempt_at: queuedAt } = claimed[0]!;
    const release = async () => must(await db.from("drive_sync_jobs").update({ claimed_until: null }).eq("id", job.id));

    try {
      const rootId = await restrictedFolderFor(db, destination);
      if (!rootId) {
        await release(); // Folder no longer verified: wait without spending attempts.
        return "not_configured";
      }
      const meta = (job.meta ?? {}) as Partial<FinanceMeta> & { driveFileId?: string };
      const { data: v, error: vErr } = await db
        .from("employee_document_versions")
        .select("storage_path, mime_type, created_at, employee_documents!employee_document_versions_document_id_fkey(employee_id)")
        .eq("id", job.document_version_id)
        .maybeSingle();
      if (vErr) throw vErr;
      if (!v) {
        await release();
        return "skipped";
      }
      if (!meta.driveFileId) {
        // The folder may have been shared since it was verified; never upload financial records into it.
        if ((await ctx.drive.listPermissions(rootId)).some((p) => p.type === "anyone" || p.type === "domain")) {
          throw Object.assign(new Error("folder_shared"), { code: "folder_shared" });
        }
        const { data: emp, error: eErr } = await db
          .from("employees")
          .select("employee_code, app_users(full_name)")
          .eq("id", one(v.employee_documents)?.employee_id ?? "")
          .maybeSingle();
        if (eErr) throw eErr;
        const code = emp?.employee_code ?? "Unknown";
        const period = meta.period ?? v.created_at.slice(0, 7);
        const folderId = await resolveFolder(
          db,
          ctx.drive,
          rootId,
          buildFinancePath(destination, { name: one(emp?.app_users)?.full_name ?? "Unknown", code, period, agreementType: meta.agreementType }),
        );
        const { data: blob, error } = await db.storage.from(DOCUMENT_BUCKET).download(v.storage_path);
        if (error || !blob) throw new Error("storage_read");
        const fileId = await ctx.drive.createFile(
          folderId,
          buildFinanceFilename(code, period, meta.docref ?? job.document_version_id.slice(0, 8)),
          v.mime_type,
          Buffer.from(await blob.arrayBuffer()),
        );
        // Persist at once, so a later failure retries without a second file.
        must(await db.from("drive_sync_jobs").update({ meta: { ...meta, driveFileId: fileId } }).eq("id", job.id));
      }
      const { data: done, error: doneError } = await db
        .from("drive_sync_jobs")
        .update({ status: "done", last_error_code: null, claimed_until: null })
        .eq("id", job.id)
        .eq("next_attempt_at", queuedAt)
        .select("id");
      if (doneError) throw doneError;
      if (!done.length) await release();
      return done.length ? "synced" : "skipped";
    } catch (e) {
      const code = ((e as { code?: unknown }).code ?? (e as Error).message ?? "error").toString().slice(0, 60);
      const attempts = attemptsBefore + 1;
      const failed = attempts >= MAX_ATTEMPTS || code === "folder_shared";
      must(
        await db
          .from("drive_sync_jobs")
          .update({
            attempts,
            last_error_code: code,
            status: failed ? "failed" : "queued",
            next_attempt_at: new Date(Date.now() + backoffMs(attempts)).toISOString(),
            claimed_until: null,
          })
          .eq("id", job.id),
      );
      // No file names or amounts in the title; one notification per job.
      if (failed) {
        await notifyEach(await activeAdminIds(), { kind: "drive_sync_failed", title: "Drive sync failed", link: "/settings", dedupeKey: `drive-sync-failed:${job.id}` });
      }
      return "failed";
    }
  } catch (e) {
    console.error("Drive sync could not record its outcome:", (e as Error).message);
    return "failed";
  }
}

/** Syncs up to `limit` due jobs. Does nothing (and spends no attempts) while Drive isn't set up. */
export async function drainDriveJobs(limit = 10, deps: SyncDeps = {}): Promise<{ synced: number; failed: number }> {
  const out = { synced: 0, failed: 0 };
  const db = deps.db ?? createAdminSupabase();
  const drive = deps.drive === undefined ? await getDriveContext() : deps.drive;
  if (!drive) return out;
  const now = new Date().toISOString();
  const { data: jobs } = await db
    .from("drive_sync_jobs")
    .select("id, work_update_id, document_version_id, destination, meta")
    .eq("status", "queued")
    .lte("next_attempt_at", now)
    .or(`claimed_until.is.null,claimed_until.lt.${now}`)
    .order("next_attempt_at")
    .limit(limit);
  for (const j of jobs ?? []) {
    const r = j.work_update_id
      ? await syncWorkUpdate(j.work_update_id, { db, drive })
      : await syncDocumentVersion({ id: j.id, document_version_id: j.document_version_id!, destination: j.destination!, meta: j.meta }, { db, drive });
    if (r === "synced") out.synced++;
    else if (r === "failed") out.failed++;
  }
  return out;
}

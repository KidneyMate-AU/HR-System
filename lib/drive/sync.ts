import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { backoffMs, MAX_ATTEMPTS } from "@/lib/outbox/backoff";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { buildFolderSegments, resolveFolder } from "./folders";
import { getDriveContext, type DriveContext } from "./connect";

type Db = SupabaseClient<Database>;
export type SyncDeps = { db?: Db; drive?: DriveContext | null };
export type SyncResult = "synced" | "failed" | "not_configured" | "skipped";

const STAGING = "work-update-staging";
const CLAIM_MS = 5 * 60_000;

/** The newest revision id: changes whenever the update is saved (updated_at also moves on sync writes). */
async function latestRevision(db: Db, id: string): Promise<string | null> {
  const { data } = await db
    .from("work_update_revisions")
    .select("id")
    .eq("work_update_id", id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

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

/** Only name, department, date, summary and links go to Drive (never HR or attendance records). */
export function summaryMarkdown(u: {
  fullName: string;
  department: string;
  workDate: string;
  status: string;
  summary: string;
  links: string[];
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
    // Claim the job: only one caller (after(), cron, retry) wins a due job; the others return.
    const { data: claimed, error: claimError } = await db
      .from("drive_sync_jobs")
      .update({ next_attempt_at: new Date(Date.now() + CLAIM_MS).toISOString() })
      .eq("work_update_id", id)
      .eq("status", "queued")
      .lte("next_attempt_at", new Date().toISOString())
      .select("attempts");
    if (claimError) throw claimError;
    if (!claimed?.length) return "skipped";
    const attemptsBefore = claimed[0]!.attempts;

    try {
      const { data: u, error: readError } = await db
        .from("work_updates")
        .select(
          "id, employee_id, work_date, status, summary, links, drive_summary_file_id, employees(employee_code, app_users(full_name), departments(name)), work_update_attachments(id, storage_path, file_name, mime_type, drive_file_id)",
        )
        .eq("id", id)
        .maybeSingle();
      if (readError) throw readError;
      if (!u) return "skipped";
      const revisionAtStart = await latestRevision(db, id);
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

      // A save during the sync re-queues the job; leave it queued so the newer text goes out too.
      const { count: unsent } = await db
        .from("work_update_attachments")
        .select("id", { count: "exact", head: true })
        .eq("work_update_id", id)
        .is("drive_file_id", null);
      const unchanged = (await latestRevision(db, id)) === revisionAtStart && !unsent;
      must(await db.from("work_updates").update({ drive_status: unchanged ? "synced" : "queued" }).eq("id", id));
      must(
        await db
          .from("drive_sync_jobs")
          .update(
            unchanged
              ? { status: "done", last_error_code: null }
              : { status: "queued", attempts: 0, next_attempt_at: new Date().toISOString() },
          )
          .eq("work_update_id", id),
      );
      return unchanged ? "synced" : "skipped";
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

/** Syncs up to `limit` due jobs. Does nothing (and spends no attempts) while Drive isn't set up. */
export async function drainDriveJobs(limit = 10, deps: SyncDeps = {}): Promise<{ synced: number; failed: number }> {
  const out = { synced: 0, failed: 0 };
  const db = deps.db ?? createAdminSupabase();
  const drive = deps.drive === undefined ? await getDriveContext() : deps.drive;
  if (!drive) return out;
  const { data: jobs } = await db
    .from("drive_sync_jobs")
    .select("work_update_id")
    .eq("status", "queued")
    .lte("next_attempt_at", new Date().toISOString())
    .order("next_attempt_at")
    .limit(limit);
  for (const j of jobs ?? []) {
    const r = await syncWorkUpdate(j.work_update_id, { db, drive });
    if (r === "synced") out.synced++;
    else if (r === "failed") out.failed++;
  }
  return out;
}

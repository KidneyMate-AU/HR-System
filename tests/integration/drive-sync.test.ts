import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/database.types";
import type { DriveClient } from "@/lib/drive/client";
import { resolveFolder } from "@/lib/drive/folders";
import { drainDriveJobs, syncWorkUpdate, type SyncResult } from "@/lib/drive/sync";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { finalizeAttachment, prepareAttachment } from "@/lib/work-updates/attachments";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
const tag = randomUUID().slice(0, 8);
const ROOT = `root-${tag}`;
let userId: string;
let client: SupabaseClient<Database>;
let today: string;
let wuId: string;

let globalN = 0; // unique ids across fakes, like Drive
class FakeDrive implements DriveClient {
  folders: string[] = [];
  folderIds: string[] = [];
  trashed: string[] = [];
  files = new Map<string, string>();
  fail = false;
  slow = false;
  /** Runs inside createFile, before it returns: a stand-in for work landing mid-sync. */
  onCreateFile?: () => Promise<void>;
  n = 0;
  private check() {
    if (this.fail) throw Object.assign(new Error("boom"), { code: "drive_down" });
  }
  async createFolder(parent: string, name: string) {
    this.check();
    if (this.slow) await new Promise((r) => setTimeout(r, 30));
    this.folders.push(`${parent}/${name}`);
    const id = `f${++globalN}`;
    this.folderIds.push(id);
    return id;
  }
  async createFile(_p: string, name: string, _m: string, body: Buffer | string) {
    this.check();
    await this.onCreateFile?.();
    const id = `file${++globalN}`;
    this.files.set(id, `${name}:${body.toString().slice(0, 200)}`);
    return id;
  }
  async updateFile(id: string, _m: string, body: Buffer | string) {
    this.check();
    this.files.set(id, `updated:${body.toString().slice(0, 200)}`);
  }
  async deleteFile(id: string) {
    this.files.delete(id);
  }
  async trashFile(id: string) {
    this.trashed.push(id);
  }
  async isPubliclyShared() {
    return false;
  }
  async listPermissions() {
    return [];
  }
}

async function save(summary: string) {
  const { data, error } = await client.rpc("save_work_update", {
    p_work_date: today,
    p_summary: summary,
    p_links: ["https://example.com/pr/1"],
    p_task_ids: [],
    p_submit: true,
  });
  if (error) throw error;
  return data!;
}

const due = () =>
  db
    .from("drive_sync_jobs")
    .update({ status: "queued", attempts: 0, next_attempt_at: new Date(Date.now() - 1000).toISOString() })
    .eq("work_update_id", wuId);
const sync = async (drive: FakeDrive | null) => {
  await due();
  return syncWorkUpdate(wuId, { db, drive: drive && { drive, rootFolderId: ROOT } });
};
const row = async () =>
  (await db.from("work_updates").select("drive_status, drive_summary_file_id").eq("id", wuId).single()).data!;

beforeAll(async () => {
  process.env.APP_ENCRYPTION_KEY ||= "integration-test-key-" + "x".repeat(32);
  const { data: admin } = await db.from("app_users").select("id").eq("role", "admin").limit(1).single();
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const res = await createEmployeeRecord(
    db,
    {
      fullName: "Drive Tester",
      email: `zzdrive.${tag}@kidneymate.test`,
      employeeCode: `ZV-${tag}`.toUpperCase(),
      jobTitle: "Test",
      departmentId: dept!.id,
      startDate: "2026-12-01",
    },
    admin!.id,
  );
  if (!res.ok) throw new Error(res.error);
  userId = res.employeeId;
  const password = `Active-${randomUUID()}`;
  const { data: u } = await db.auth.admin.updateUserById(userId, { ban_duration: "none", password });
  await db.from("app_users").update({ status: "active" }).eq("id", userId);
  client = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email: u.user!.email!, password });
  if (error) throw error;
  const { data: org } = await db.from("org_settings").select("reporting_tz").single();
  today = new Intl.DateTimeFormat("en-CA", { timeZone: org!.reporting_tz }).format(new Date());
  wuId = await save("Did things");
});

afterAll(async () => {
  await db.from("work_updates").delete().eq("employee_id", userId);
  await db.from("tasks").delete().eq("assignee_employee_id", userId);
  await db.from("drive_folders").delete().like("path", `${ROOT}:%`);
  await db.from("employees").delete().eq("id", userId);
  await db.from("app_users").delete().eq("id", userId);
  await db.auth.admin.deleteUser(userId);
});

describe("Drive sync", () => {
  it("not configured: no throw, status stays not_configured, update kept", async () => {
    expect(await sync(null)).toBe("not_configured");
    expect((await row()).drive_status).toBe("not_configured");
    expect((await db.from("work_updates").select("summary").eq("id", wuId).single()).data!.summary).toBe("Did things");
  });

  it("a Drive error records failed and an attempt, and recovers on retry", async () => {
    const drive = new FakeDrive();
    drive.fail = true;
    expect(await sync(drive)).toBe("failed");
    expect((await row()).drive_status).toBe("failed");
    const { data: job } = await db.from("drive_sync_jobs").select("attempts, last_error_code").eq("work_update_id", wuId).single();
    expect(job).toEqual({ attempts: 1, last_error_code: "drive_down" });
    const { data: j2 } = await db.from("drive_sync_jobs").select("next_attempt_at").eq("work_update_id", wuId).single();
    expect(new Date(j2!.next_attempt_at).getTime()).toBeGreaterThan(Date.now());
    drive.fail = false;
    expect(await sync(drive)).toBe("synced");
  });

  it("first sync creates the folder path once and the file once; the second updates the same file", async () => {
    await db.from("work_updates").update({ drive_summary_file_id: null }).eq("id", wuId);
    await db.from("drive_folders").delete().like("path", `${ROOT}:%`);
    const drive = new FakeDrive();
    expect(await sync(drive)).toBe("synced");
    expect(drive.folders).toHaveLength(6);
    expect([...drive.files.values()].filter((f) => f.startsWith("work-update.md"))).toHaveLength(1);
    const id = (await row()).drive_summary_file_id!;

    await save("Did more things");
    expect(await sync(drive)).toBe("synced");
    expect(drive.folders).toHaveLength(6);
    expect(drive.files.size).toBe(1);
    expect((await row()).drive_summary_file_id).toBe(id);
    expect(drive.files.get(id)).toContain("Did more things");
  });

  it("concurrent syncs claim the job once and write one summary file", async () => {
    await db.from("work_updates").update({ drive_summary_file_id: null }).eq("id", wuId);
    await due();
    const drive = new FakeDrive();
    const run = () => syncWorkUpdate(wuId, { db, drive: { drive, rootFolderId: ROOT } });
    const results = await Promise.all([run(), run()]);
    expect(results.sort()).toEqual(["skipped", "synced"]);
    expect([...drive.files.values()].filter((f) => f.startsWith("work-update.md"))).toHaveLength(1);
  });

  it("a save that lands during a sync leaves the job queued and still produces one summary file", async () => {
    await db.from("work_updates").update({ drive_summary_file_id: null }).eq("id", wuId);
    await due();
    const drive = new FakeDrive();
    const ctx = { drive, rootFolderId: ROOT };
    let second: SyncResult | undefined;
    drive.onCreateFile = async () => {
      if (second) return;
      await save("Saved mid-sync");
      second = await syncWorkUpdate(wuId, { db, drive: ctx }); // the save's own after() sync
    };
    expect(await syncWorkUpdate(wuId, { db, drive: ctx })).toBe("skipped");
    expect(second).toBe("skipped");
    const { data: job } = await db.from("drive_sync_jobs").select("status, claimed_until").eq("work_update_id", wuId).single();
    expect(job).toEqual({ status: "queued", claimed_until: null });
    expect((await row()).drive_status).toBe("queued");

    await due();
    expect(await syncWorkUpdate(wuId, { db, drive: ctx })).toBe("synced");
    expect(drive.files.size).toBe(1);
    expect([...drive.files.values()][0]).toContain("Saved mid-sync");
  });

  it("two concurrent first syncs for the same path keep one folder per level", async () => {
    const drive = new FakeDrive();
    drive.slow = true;
    const segments = ["Race", `Path ${tag}`];
    const [a, b] = await Promise.all([resolveFolder(db, drive, ROOT, segments), resolveFolder(db, drive, ROOT, segments)]);
    expect(a).toBe(b);
    const live = drive.folderIds.filter((id) => !drive.trashed.includes(id));
    expect(live).toHaveLength(2);
    expect(live).toContain(a);
    const { data: cached } = await db.from("drive_folders").select("folder_id").like("path", `${ROOT}:Race%`);
    expect(cached!.map((c) => c.folder_id).sort()).toEqual([...live].sort());
  });

  it("uploads an attachment once and deletes its staging object", async () => {
    const body = Buffer.from("a,b\n1,2\n");
    const prep = await prepareAttachment(db, userId, {
      workUpdateId: wuId,
      mimeType: "text/csv",
      sizeBytes: body.length,
      fileName: "data.csv",
    });
    if (!prep.ok) throw new Error(prep.error);
    const path = JSON.parse(Buffer.from(prep.pendingId!.split(".")[0]!, "base64url").toString()).path as string;
    const { data: up } = await db.storage.from("work-update-staging").createSignedUploadUrl(path);
    await db.storage.from("work-update-staging").uploadToSignedUrl(path, up!.token, body, { contentType: "text/csv" });
    expect((await finalizeAttachment(db, userId, prep.pendingId!)).ok).toBe(true);

    const drive = new FakeDrive();
    await due();
    expect(await drainDriveJobs(10, { db, drive: { drive, rootFolderId: ROOT } })).toMatchObject({ synced: 1 });
    expect(await sync(drive)).toBe("synced");
    console.log("FILES", JSON.stringify([...drive.files.values()]), JSON.stringify((await db.from("work_update_attachments").select("drive_file_id").eq("work_update_id", wuId)).data));
    expect([...drive.files.values()].filter((f) => f.startsWith("data.csv"))).toHaveLength(1);
    const { data: att } = await db.from("work_update_attachments").select("drive_file_id").eq("work_update_id", wuId).single();
    expect(att!.drive_file_id).toBeTruthy();
    const { data: left } = await db.storage.from("work-update-staging").list(path.slice(0, path.lastIndexOf("/")));
    expect(left).toHaveLength(0);
  });
});

describe("work update task links", () => {
  it("survive a resave that leaves the picker untouched, and go to Drive by title", async () => {
    const { data: task, error } = await db.from("tasks").insert({ title: `Linked ${tag}`, assignee_employee_id: userId }).select("id").single();
    if (error) throw error;
    const links = async () => (await db.from("work_update_tasks").select("task_id").eq("work_update_id", wuId)).data!.map((l) => l.task_id);
    const saveWith = async (taskIds?: string[]) => {
      const res = await client.rpc("save_work_update", { p_work_date: today, p_summary: "Linked work", p_links: [], p_task_ids: taskIds, p_submit: false });
      if (res.error) throw res.error;
    };

    await saveWith([task.id]);
    expect(await links()).toEqual([task.id]);
    await saveWith(); // the untouched picker sends nothing
    expect(await links()).toEqual([task.id]);
    const { data: rev } = await db.from("work_update_revisions").select("task_ids").eq("work_update_id", wuId).order("created_at", { ascending: false }).limit(1).single();
    expect(rev!.task_ids).toEqual([task.id]);

    await db.from("work_updates").update({ drive_summary_file_id: null }).eq("id", wuId);
    const drive = new FakeDrive();
    expect(await sync(drive)).toBe("synced");
    expect([...drive.files.values()].find((f) => f.startsWith("work-update.md"))).toContain(`## Tasks\n\n- Linked ${tag}`);

    await saveWith([]); // cleared on purpose
    expect(await links()).toEqual([]);
  });
});

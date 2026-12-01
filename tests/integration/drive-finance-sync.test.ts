import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DriveClient } from "@/lib/drive/client";
import { enqueueDocumentSync, syncDocumentVersion } from "@/lib/drive/sync";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { verifyRestrictedFolder } from "@/lib/drive/restricted";
import { DOCUMENT_BUCKET } from "@/lib/documents/rules";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
const tag = randomUUID().slice(0, 8);
const CODE = `ZF-${tag}`.toUpperCase();
const FINANCE_ROOT = `fin-${tag}`;
let userId: string;
let versionId: string;
let adminId: string;
let saved: { ciphertext: string; config: unknown } | null = null;

class FakeDrive implements DriveClient {
  folders: string[] = [];
  files: { parent: string; name: string }[] = [];
  down = false;
  perms: { type: string; label: string }[] = [];
  n = 0;
  private check() {
    if (this.down) throw Object.assign(new Error("boom"), { code: "drive_down" });
  }
  async createFolder(parent: string, name: string) {
    this.check();
    this.folders.push(name);
    return `fold-${tag}-${++this.n}`;
  }
  async createFile(parent: string, name: string) {
    this.check();
    this.files.push({ parent, name });
    return `file-${++this.n}`;
  }
  async updateFile() {}
  async deleteFile() {}
  async trashFile() {}
  async isPubliclyShared() {
    return false;
  }
  async listPermissions() {
    return this.perms;
  }
}

async function setRestricted(r: Record<string, unknown>) {
  const { error } = await db.from("integration_credentials").upsert({ provider: "google_drive", ciphertext: saved?.ciphertext ?? "test", config: { ...((saved?.config ?? {}) as object), restricted: r } as never }, { onConflict: "provider" });
  if (error) throw error;
}
const job = async () => (await db.from("drive_sync_jobs").select("*").eq("document_version_id", versionId).maybeSingle()).data;

beforeAll(async () => {
  saved = (await db.from("integration_credentials").select("ciphertext, config").eq("provider", "google_drive").maybeSingle()).data;
  ({ data: { id: adminId } } = (await db.from("app_users").select("id").eq("role", "admin").limit(1).single()) as { data: { id: string } });
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const res = await createEmployeeRecord(db, { fullName: "Fin/Tester", email: `zzfin.${tag}@kidneymate.test`, employeeCode: CODE, jobTitle: "T", departmentId: dept!.id, startDate: "2026-12-01" }, adminId);
  if (!res.ok) throw new Error(res.error);
  userId = res.employeeId;
  const docId = randomUUID();
  versionId = randomUUID();
  const path = `test/${tag}/inv.pdf`;
  await db.storage.from(DOCUMENT_BUCKET).upload(path, Buffer.from("%PDF-1.4 test"), { contentType: "application/pdf" });
  await db.from("employee_documents").insert({ id: docId, employee_id: userId, type: "invoice", title: "Invoice", created_by: adminId });
  await db.from("employee_document_versions").insert({ id: versionId, document_id: docId, version_no: 1, storage_path: path, mime_type: "application/pdf", size_bytes: 13, uploaded_by: adminId });
});

afterAll(async () => {
  await db.from("drive_sync_jobs").delete().eq("document_version_id", versionId);
  await db.from("drive_folders").delete().like("path", `${FINANCE_ROOT}:%`);
  await db.from("notifications").delete().like("dedupe_key", "drive-sync-failed:%");
  if (saved) await db.from("integration_credentials").update({ config: saved.config as never }).eq("provider", "google_drive");
  else await db.from("integration_credentials").delete().eq("provider", "google_drive");
  await db.from("employee_document_versions").delete().eq("id", versionId);
  await db.from("employee_documents").delete().eq("employee_id", userId);
  await db.from("employees").delete().eq("id", userId);
  await db.from("app_users").delete().eq("id", userId);
  await db.auth.admin.deleteUser(userId);
});

const meta = { docref: "KM-2026-000123", period: "2026-12" };

describe("restricted Drive archiving", () => {
  it("an unverified folder means no job", async () => {
    await setRestricted({});
    expect(await enqueueDocumentSync(versionId, "invoices", meta, { db })).toBe("not_configured");
    expect(await job()).toBeNull();
  });

  it("verification refuses public, domain and work-update folders; saves only when confirmed", async () => {
    await setRestricted({});
    const drive = new FakeDrive();
    const o = { db, drive, adminId, confirmed: true };
    drive.perms = [{ type: "anyone", label: "anyone" }];
    expect((await verifyRestrictedFolder("03", FINANCE_ROOT, o)).ok).toBe(false);
    drive.perms = [{ type: "domain", label: "d" }];
    expect((await verifyRestrictedFolder("03", FINANCE_ROOT, o)).ok).toBe(false);
    drive.perms = [{ type: "user", label: "a@x.test" }];
    expect(await verifyRestrictedFolder("03", FINANCE_ROOT, { ...o, confirmed: false })).toMatchObject({ ok: true, saved: false, people: ["a@x.test"] });
    expect(await verifyRestrictedFolder("03", FINANCE_ROOT, o)).toMatchObject({ ok: true, saved: true });
    expect((await verifyRestrictedFolder("01", FINANCE_ROOT, o)).ok).toBe(false); // already used by 03
  });

  it("syncs the invoice to 03/YYYY/MM/Name/Invoices/ with the spec filename", async () => {
    expect(await enqueueDocumentSync(versionId, "invoices", meta, { db })).toBe("queued");
    const drive = new FakeDrive();
    const j = (await job())!;
    // Direct, not drainDriveJobs: a shared drain would also take other tests' work-update jobs.
    expect(await syncDocumentVersion({ id: j.id, document_version_id: versionId, destination: "invoices", meta: j.meta }, { db, drive: { drive, rootFolderId: "work" } })).toBe("synced");
    expect(drive.folders).toEqual(["2026", "12", `Fin-Tester — ${CODE}`, "Invoices"]);
    expect(drive.files.map((f) => f.name)).toEqual([`${CODE}_2026-12_KM-2026-000123.pdf`]);
    expect((await job())!.status).toBe("done");
  });

  it("a Drive outage leaves the job queued with back-off, then fails after 10 attempts and notifies admins once", async () => {
    await db.from("drive_sync_jobs").update({ status: "queued", attempts: 0, meta, next_attempt_at: new Date(Date.now() - 1000).toISOString() }).eq("document_version_id", versionId);
    const drive = new FakeDrive();
    drive.down = true;
    const j = (await job())!;
    const run = () => syncDocumentVersion({ id: j.id, document_version_id: versionId, destination: "invoices", meta }, { db, drive: { drive, rootFolderId: "w" } });
    expect(await run()).toBe("failed");
    const after = (await job())!;
    expect(after).toMatchObject({ status: "queued", attempts: 1, last_error_code: "drive_down" });
    expect(new Date(after.next_attempt_at).getTime()).toBeGreaterThan(Date.now());
    await db.from("drive_sync_jobs").update({ attempts: 9, next_attempt_at: new Date(Date.now() - 1000).toISOString() }).eq("id", j.id);
    expect(await run()).toBe("failed");
    expect((await job())!.status).toBe("failed");
    const { data: n } = await db.from("notifications").select("title").eq("dedupe_key", `drive-sync-failed:${j.id}`);
    expect(n!.length).toBeGreaterThan(0);
    expect(n!.every((x) => x.title === "Drive sync failed")).toBe(true);
  });

  it("a folder shared after verification fails the job at once with folder_shared and uploads nothing", async () => {
    const j = (await job())!;
    await db.from("drive_sync_jobs").update({ status: "queued", attempts: 0, meta, next_attempt_at: new Date(Date.now() - 1000).toISOString() }).eq("id", j.id);
    const drive = new FakeDrive();
    drive.perms = [{ type: "anyone", label: "anyone" }];
    expect(await syncDocumentVersion({ id: j.id, document_version_id: versionId, destination: "invoices", meta }, { db, drive: { drive, rootFolderId: "w" } })).toBe("failed");
    expect(await job()).toMatchObject({ status: "failed", last_error_code: "folder_shared" });
    expect(drive.files).toEqual([]);
  });
});

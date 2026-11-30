import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Database } from "@/lib/database.types";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { listDocumentsWith } from "@/lib/documents/queries";
import {
  finalizeUpload,
  prepareUpload,
  resolveDownload,
  setVisibility,
  type Actor,
} from "@/lib/documents/service";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const tag = randomUUID().slice(0, 8);
const created: string[] = [];
const paths = { "hr-documents": new Set<string>(), avatars: new Set<string>() };
let adminId: string;
let admin: Actor;
let a: { id: string; client: SupabaseClient<Database>; actor: Actor };
let b: { id: string; client: SupabaseClient<Database> };

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

async function employee(suffix: string) {
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const res = await createEmployeeRecord(
    db,
    {
      fullName: `Doc Tester ${suffix}`,
      email: `zzdoc.${tag}.${suffix}@kidneymate.test`,
      employeeCode: `ZD-${tag}-${suffix}`.slice(0, 20).toUpperCase(),
      jobTitle: "Test",
      departmentId: dept!.id,
      startDate: "2026-12-01",
    },
    adminId,
  );
  if (!res.ok) throw new Error(res.error);
  created.push(res.employeeId);
  const password = `Active-${randomUUID()}`;
  const { data, error } = await db.auth.admin.updateUserById(res.employeeId, { ban_duration: "none", password });
  if (error) throw error;
  await db.from("app_users").update({ status: "active" }).eq("id", res.employeeId);
  const client = createClient<Database>(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: e2 } = await client.auth.signInWithPassword({ email: data.user.email!, password });
  if (e2) throw e2;
  return { id: res.employeeId, client };
}

async function upload(
  actor: Actor,
  input: Parameters<typeof prepareUpload>[2],
  body: Buffer = PDF,
  bucket: "hr-documents" | "avatars" = "hr-documents",
) {
  const prep = await prepareUpload(db, actor, input);
  if (!prep.ok) throw new Error(`prepare failed: ${prep.error}`);
  const { error } = await db.storage.from(bucket).uploadToSignedUrl(prep.path!, prep.token!, body, {
    contentType: input.mimeType,
  });
  if (error) throw error;
  paths[bucket].add(prep.path!);
  return prep;
}

const docInput = (employeeId: string, extra: Record<string, unknown> = {}) =>
  ({
    kind: "document",
    employeeId,
    type: "resume",
    title: "Resume",
    mimeType: "application/pdf",
    sizeBytes: PDF.length,
    fileName: "cv.pdf",
    ...extra,
  }) as Parameters<typeof prepareUpload>[2];

beforeAll(async () => {
  process.env.APP_ENCRYPTION_KEY ||= "integration-test-key-" + "x".repeat(32);
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM;
  const { data } = await db.from("app_users").select("id").eq("role", "admin").limit(1).single();
  adminId = data!.id;
  admin = { id: adminId, role: "admin", status: "active" };
  const ea = await employee("a");
  a = { ...ea, actor: { id: ea.id, role: "employee", status: "active" } };
  b = await employee("b");
});

afterAll(async () => {
  for (const bucket of ["hr-documents", "avatars"] as const) {
    if (paths[bucket].size) await db.storage.from(bucket).remove([...paths[bucket]]);
  }
  for (const id of created) {
    const { data: docs } = await db.from("employee_documents").select("id").eq("employee_id", id);
    const ids = (docs ?? []).map((d) => d.id);
    if (ids.length) {
      await db.from("employee_documents").update({ current_version_id: null }).in("id", ids);
      await db.from("employee_document_versions").delete().in("document_id", ids);
      await db.from("employee_documents").delete().in("id", ids);
    }
    await db.from("auth_tokens").delete().eq("user_id", id);
    await db.from("employees").delete().eq("id", id);
    await db.from("app_users").delete().eq("id", id);
    await db.auth.admin.deleteUser(id);
  }
});

describe("document upload lifecycle", () => {
  let documentId: string;
  let v1: string;
  let v2: string;

  it("admin uploads version 1, then version 2 of the same document", async () => {
    const p1 = await upload(admin, docInput(a.id, { type: "nda", title: "Agreement" }));
    const f1 = await finalizeUpload(db, admin, p1.pendingId!);
    expect(f1.ok).toBe(true);
    documentId = f1.documentId!;
    v1 = f1.versionId!;

    const p2 = await upload(admin, docInput(a.id, { documentId, type: "nda", title: "Agreement" }));
    expect(p2.path).toBe(`${a.id}/${documentId}/v2.pdf`);
    const f2 = await finalizeUpload(db, admin, p2.pendingId!);
    expect(f2.ok).toBe(true);
    v2 = f2.versionId!;

    const { data: doc } = await db.from("employee_documents").select("*").eq("id", documentId).single();
    expect(doc!.current_version_id).toBe(v2);
    expect(doc!.visible_to_employee).toBe(false);
    const { data: versions } = await db
      .from("employee_document_versions")
      .select("version_no")
      .eq("document_id", documentId)
      .order("version_no");
    expect(versions!.map((v) => v.version_no)).toEqual([1, 2]);
  });

  it("hides the document from its employee until visible; never from another employee", async () => {
    expect((await listDocumentsWith(a.client, a.id)).length).toBe(0);
    expect(await resolveDownload(v1, a.client)).toBeNull();

    expect((await setVisibility(db, documentId, true)).ok).toBe(true);
    const list = await listDocumentsWith(a.client, a.id);
    expect(list.map((d) => d.id)).toEqual([documentId]);
    expect(list[0]!.current?.versionNo).toBe(2);
    const dl = await resolveDownload(v1, a.client);
    expect(dl?.storagePath).toBe(`${a.id}/${documentId}/v1.pdf`);

    const { data: rows } = await b.client.from("employee_document_versions").select("id").eq("id", v1);
    expect(rows).toEqual([]);
    expect(await resolveDownload(v1, b.client)).toBeNull();
    expect(await resolveDownload(v2, b.client)).toBeNull();
    expect(await resolveDownload(randomUUID(), b.client)).toBeNull();

    // And hidden again once the admin switches it off.
    await setVisibility(db, documentId, false);
    expect(await resolveDownload(v1, a.client)).toBeNull();
  });
});

describe("offer letter uploads", () => {
  it("prepareDocumentUpload refuses the offer_letter type", async () => {
    vi.resetModules();
    const me = { id: adminId, role: "admin", status: "active" };
    vi.doMock("next/cache", () => ({ revalidatePath: vi.fn() }));
    vi.doMock("@/lib/auth/guards", () => ({ getCurrentAppUser: async () => me, requireAdmin: async () => me, requireEmployee: vi.fn() }));
    const { prepareDocumentUpload } = await import("@/lib/documents/actions");
    const res = await prepareDocumentUpload(docInput(a.id, { type: "offer_letter", title: "Offer" }) as never);
    expect(res.ok).toBe(false);
    vi.doUnmock("@/lib/auth/guards");
    vi.doUnmock("next/cache");
  });
});

describe("offer letter visibility", () => {
  it("is never switched by hand: only issuing the offer shares it", async () => {
    const p = await upload(admin, docInput(a.id, { type: "offer_letter", title: "Offer" }));
    const f = await finalizeUpload(db, admin, p.pendingId!);
    expect(f.ok).toBe(true);
    expect(await setVisibility(db, f.documentId!, true)).toEqual({
      ok: false,
      error: "Offer letters are shared by issuing the offer.",
    });
    const { data } = await db.from("employee_documents").select("visible_to_employee").eq("id", f.documentId!).single();
    expect(data?.visible_to_employee).toBe(false);
  });
});

describe("prepare and finalize guards", () => {
  it("refuses disallowed files before issuing an upload URL", async () => {
    const bad = await prepareUpload(db, admin, docInput(a.id, { mimeType: "application/x-msdownload" }));
    expect(bad.ok).toBe(false);
    expect(bad.uploadUrl).toBeUndefined();
    const big = await prepareUpload(db, admin, docInput(a.id, { sizeBytes: 15 * 1024 * 1024 }));
    expect(big).toMatchObject({ ok: false, error: "Files must be 10 MB or smaller." });
  });

  it("limits employees to their own resume while onboarding or active", async () => {
    expect((await prepareUpload(db, a.actor, docInput(a.id, { type: "nda" }))).ok).toBe(false);
    expect((await prepareUpload(db, a.actor, docInput(b.id))).ok).toBe(false);
    expect((await prepareUpload(db, a.actor, docInput(a.id, { type: "other", title: "Certificate" }))).ok).toBe(true);
    expect((await prepareUpload(db, a.actor, docInput(b.id, { type: "other" }))).ok).toBe(false);
    expect((await prepareUpload(db, { ...a.actor, status: "suspended" }, docInput(a.id))).ok).toBe(false);
    expect((await prepareUpload(db, { ...a.actor, status: "invited" }, docInput(a.id))).ok).toBe(false);

    const p = await upload(a.actor, docInput(a.id));
    const f = await finalizeUpload(db, a.actor, p.pendingId!);
    expect(f.ok).toBe(true);
    const { data } = await db.from("employee_documents").select("visible_to_employee").eq("id", f.documentId!).single();
    expect(data!.visible_to_employee).toBe(true);
  });

  it("refuses an employee adding a version to a hidden admin-created resume", async () => {
    const p = await upload(admin, docInput(a.id, { title: "Hidden resume" }));
    const f = await finalizeUpload(db, admin, p.pendingId!);
    expect(f.ok).toBe(true);
    const res = await prepareUpload(db, a.actor, docInput(a.id, { documentId: f.documentId }));
    expect(res.ok).toBe(false);
    await setVisibility(db, f.documentId!, true);
    expect((await prepareUpload(db, a.actor, docInput(a.id, { documentId: f.documentId }))).ok).toBe(true);
  });

  it("rejects a tampered, foreign or replayed pendingId", async () => {
    const p = await upload(admin, docInput(a.id, { title: "Tamper" }));
    const [body, sig] = p.pendingId!.split(".");
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(body!, "base64url").toString()), employeeId: b.id }),
    ).toString("base64url");
    expect((await finalizeUpload(db, admin, `${forged}.${sig}`)).ok).toBe(false);
    expect((await finalizeUpload(db, a.actor, p.pendingId!)).ok).toBe(false); // someone else's token
    expect((await finalizeUpload(db, admin, "nonsense")).ok).toBe(false);

    const ok = await finalizeUpload(db, admin, p.pendingId!);
    expect(ok.ok).toBe(true);
    const replay = await finalizeUpload(db, admin, p.pendingId!);
    expect(replay.ok).toBe(false);
    // The replay must not have removed the object the first finalize committed.
    const { data } = await db.storage.from("hr-documents").download(p.path!);
    expect(data).not.toBeNull();
  });

  it("refuses to finalize when nothing was uploaded", async () => {
    const prep = await prepareUpload(db, admin, docInput(a.id, { title: "Nothing" }));
    expect(prep.ok).toBe(true);
    expect((await finalizeUpload(db, admin, prep.pendingId!)).ok).toBe(false);
  });

  it("removes the object and creates no rows when the stored size differs", async () => {
    const prep = await prepareUpload(db, admin, docInput(a.id, { title: "Lies", sizeBytes: PDF.length + 5 }));
    await db.storage.from("hr-documents").uploadToSignedUrl(prep.path!, prep.token!, PDF, { contentType: "application/pdf" });
    expect((await finalizeUpload(db, admin, prep.pendingId!)).ok).toBe(false);
    const { data } = await db.storage.from("hr-documents").download(prep.path!);
    expect(data).toBeNull();
    const { data: docs } = await db.from("employee_documents").select("id").eq("title", "Lies");
    expect(docs).toEqual([]);
  });

  it("the bucket itself rejects a 15 MB upload to a forged path", async () => {
    const path = `${a.id}/${randomUUID()}/v1.pdf`;
    const { data: signed, error } = await db.storage.from("hr-documents").createSignedUploadUrl(path);
    expect(error).toBeNull();
    const res = await db.storage
      .from("hr-documents")
      .uploadToSignedUrl(path, signed!.token, Buffer.alloc(15 * 1024 * 1024, 1), { contentType: "application/pdf" });
    expect(res.error).not.toBeNull();
    paths["hr-documents"].add(path);
  });
});

describe("avatars", () => {
  it("uploads for self, updates avatar_path, and replaces the previous object", async () => {
    const PNG = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64",
    );
    const input = { kind: "avatar", employeeId: a.id, mimeType: "image/png", sizeBytes: PNG.length, fileName: "me.png" } as const;
    const p1 = await upload(a.actor, input, PNG, "avatars");
    expect(p1.path).toMatch(new RegExp(`^${a.id}/avatar-\\d+\\.png$`));
    expect((await finalizeUpload(db, a.actor, p1.pendingId!)).ok).toBe(true);
    const { data: e1 } = await db.from("employees").select("avatar_path").eq("id", a.id).single();
    expect(e1!.avatar_path).toBe(p1.path);

    await new Promise((r) => setTimeout(r, 5));
    const p2 = await upload(a.actor, input, PNG, "avatars");
    expect((await finalizeUpload(db, a.actor, p2.pendingId!)).ok).toBe(true);
    const { data: e2 } = await db.from("employees").select("avatar_path").eq("id", a.id).single();
    expect(e2!.avatar_path).toBe(p2.path);
    expect((await db.storage.from("avatars").download(p1.path!)).data).toBeNull();

    expect((await prepareUpload(db, a.actor, { ...input, employeeId: b.id })).ok).toBe(false);
    expect((await prepareUpload(db, admin, { ...input, mimeType: "application/pdf", fileName: "x.pdf" })).ok).toBe(false);
  });
});

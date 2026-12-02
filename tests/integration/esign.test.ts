import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { deflateSync, crc32 } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Database } from "@/lib/database.types";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import type { Actor } from "@/lib/documents/service";
import { createOfferDraftWith, generateSignedCopyWith, issueOfferWith, signAndAcceptWith } from "@/lib/offers/service";
import { listOffersWith } from "@/lib/offers/queries";
import { deleteOffers } from "../support/cleanup";
import { localServiceClient } from "../support/local-supabase";

const enqueue = vi.hoisted(() => vi.fn(async () => "queued"));
vi.mock("@/lib/drive/sync", async (orig) => ({ ...(await orig<typeof import("@/lib/drive/sync")>()), enqueueDocumentSync: enqueue }));

const db = localServiceClient();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const tag = randomUUID().slice(0, 8);
const created: string[] = [];
const offerIds: string[] = [];
const templateIds: string[] = [];
const ORIGIN = "http://staff.localhost:3000";
let adminId: string;
let admin: Actor;
let a: { id: string; client: SupabaseClient<Database> };
const deps = () => ({ user: db, service: db, origin: ORIGIN });

async function employee(suffix: string) {
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const res = await createEmployeeRecord(
    db,
    {
      fullName: `Offer Tester ${suffix}`,
      email: `zzoffer.${tag}.${suffix}@kidneymate.test`,
      employeeCode: `ZO-${tag}-${suffix}`.slice(0, 20).toUpperCase(),
      jobTitle: "Nurse",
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

beforeAll(async () => {
  process.env.APP_ENCRYPTION_KEY ||= "integration-test-key-" + "x".repeat(32);
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM;
  const { data } = await db.from("app_users").select("id").eq("role", "admin").limit(1).single();
  adminId = data!.id;
  admin = { id: adminId, role: "admin", status: "active" };
  a = await employee("a");
});

afterAll(async () => {
  deleteOffers(offerIds);
  if (templateIds.length) {
    await db.from("offer_letter_templates").delete().in("id", templateIds);
  }
  for (const id of created) {
    const { data: docs } = await db.from("employee_documents").select("id").eq("employee_id", id);
    const ids = (docs ?? []).map((d) => d.id);
    if (ids.length) {
      const { data: vers } = await db.from("employee_document_versions").select("storage_path").in("document_id", ids);
      const paths = (vers ?? []).map((v) => v.storage_path);
      if (paths.length) await db.storage.from("hr-documents").remove(paths);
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


function pngDataUrl(): string {
  const w = 40;
  const raw = Buffer.alloc((w * 4 + 1) * w);
  for (let i = 0; i < raw.length; i++) raw[i] = i % (w * 4 + 1) === 0 ? 0 : (i * 7919) % 251; // each row starts with filter type 0
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), data])) >>> 0);
    return Buffer.concat([len, Buffer.from(type), data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(w, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

describe("sign to accept", () => {
  it("signs, accepts, files the signed PDF and queues it for the agreements folder", async () => {
    const issued = await createOfferDraftWith(deps(), admin, a.id);
    const offerId = issued.offerId!;
    offerIds.push(offerId);
    expect((await issueOfferWith(deps(), admin, offerId)).ok).toBe(true);
    const { data: offer } = await db.from("offer_letters").select("current_version_id").eq("id", offerId).single();
    const versionId = offer!.current_version_id!;
    const sd = { user: a.client, service: db, ip: "203.0.113.9", userAgent: "vitest" };
    const me: Actor = { id: a.id, role: "employee", status: "active" };

    const wrong = await signAndAcceptWith(sd, me, offerId, versionId, "Somebody Else", pngDataUrl());
    expect(wrong).toMatchObject({ ok: false, error: "Type your full legal name exactly as shown" });
    expect((await signAndAcceptWith(sd, me, offerId, versionId, "Offer Tester a", "data:image/png;base64,AAAA")).ok).toBe(false);

    const res = await signAndAcceptWith(sd, me, offerId, versionId, "offer tester A", pngDataUrl());
    expect(res).toMatchObject({ ok: true, copyMade: true });

    const { data: o } = await db.from("offer_letters").select("status, signed_document_version_id").eq("id", offerId).single();
    expect(o!.status).toBe("accepted");
    expect(o!.signed_document_version_id).toBeTruthy();
    const { data: dv } = await db.from("employee_document_versions").select("document_id").eq("id", o!.signed_document_version_id!).single();
    const { data: doc } = await db.from("employee_documents").select("type, employee_id, visible_to_employee").eq("id", dv!.document_id).single();
    expect(doc).toMatchObject({ type: "signed_agreement", employee_id: a.id, visible_to_employee: true });
    expect(enqueue).toHaveBeenCalledWith(o!.signed_document_version_id, "agreements", expect.anything());

    const [row] = await listOffersWith(a.client, a.id);
    expect(row!.signature).toMatchObject({ signerName: "offer tester A", signedDocumentVersionId: o!.signed_document_version_id });

    // Regenerating once the copy exists changes nothing.
    expect((await generateSignedCopyWith(db, admin, row!.signature!.id)).ok).toBe(true);
    const { count } = await db.from("employee_documents").select("id", { count: "exact", head: true }).eq("employee_id", a.id).eq("type", "signed_agreement");
    expect(count).toBe(1);
  });
});

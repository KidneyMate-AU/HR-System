import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/database.types";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import type { Actor } from "@/lib/documents/service";
import {
  createOfferDraftWith,
  issueOfferWith,
  respondToOfferWith,
  saveOfferDraftWith,
  saveOfferTemplateWith,
  setDefaultOfferTemplateWith,
} from "@/lib/offers/service";
import { resolveDownload } from "@/lib/documents/service";
import { listOffersWith } from "@/lib/offers/queries";
import { deleteOffers } from "../support/cleanup";
import { localServiceClient } from "../support/local-supabase";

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
let b: { id: string; client: SupabaseClient<Database> };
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
  b = await employee("b");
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

describe("offer letter lifecycle", () => {
  let offerId: string;
  let v1: string;
  let v2: string;
  let documentId: string;

  it("creates a draft from the default template, merged with the employee's details", async () => {
    const res = await createOfferDraftWith(deps(), admin, a.id);
    expect(res.ok).toBe(true);
    offerId = res.offerId!;
    offerIds.push(offerId);
    const { data: offer } = await db.from("offer_letters").select("status, created_by").eq("id", offerId).single();
    expect(offer).toMatchObject({ status: "draft", created_by: adminId });
    const { data: draft } = await db.from("offer_letter_drafts").select("body_md").eq("offer_id", offerId).single();
    expect(draft!.body_md).toContain("Offer Tester a");
    expect(draft!.body_md).toContain("Nurse");
    expect(draft!.body_md).toContain("{{offer_date}}");
    expect(draft!.body_md.replace("{{offer_date}}", "")).not.toContain("{{");
  });

  it("keeps drafts away from employees, even once issued", async () => {
    const { data } = await a.client.from("offer_letter_drafts").select("offer_id");
    expect(data).toEqual([]);
    const { data: offers } = await a.client.from("offer_letters").select("id");
    expect(offers).toEqual([]);
  });

  it("rejects an oversized draft body", async () => {
    const res = await saveOfferDraftWith(deps(), offerId, "x".repeat(20001));
    expect(res.ok).toBe(false);
  });

  it("issues version 1: a PDF is stored as the employee's visible offer letter document", async () => {
    const res = await issueOfferWith(deps(), admin, offerId);
    expect(res).toMatchObject({ ok: true, delivery: { emailed: false } });

    const { data: offer } = await db.from("offer_letters").select("*").eq("id", offerId).single();
    expect(offer!.status).toBe("issued");
    const { data: versions } = await db.from("offer_letter_versions").select("*").eq("offer_id", offerId);
    expect(versions!.length).toBe(1);
    expect(versions![0]!.version_no).toBe(1);
    expect(offer!.current_version_id).toBe(versions![0]!.id);
    v1 = versions![0]!.id;

    const { data: dv } = await db
      .from("employee_document_versions")
      .select("id, version_no, storage_path, mime_type, document_id")
      .eq("id", versions![0]!.document_version_id)
      .single();
    expect(dv).toMatchObject({ version_no: 1, mime_type: "application/pdf" });
    documentId = dv!.document_id;
    const { data: doc } = await db.from("employee_documents").select("*").eq("id", documentId).single();
    expect(doc).toMatchObject({
      type: "offer_letter",
      title: "Offer letter",
      visible_to_employee: true,
      employee_id: a.id,
      current_version_id: dv!.id,
    });
    // The employee can open the PDF the moment issue returns.
    const mine = await resolveDownload(dv!.id, a.client);
    expect(mine).toMatchObject({ mimeType: "application/pdf" });
    const { data: draftsAfter } = await a.client.from("offer_letter_drafts").select("offer_id");
    expect(draftsAfter).toEqual([]);
    const { data: file, error } = await db.storage.from("hr-documents").download(dv!.storage_path);
    expect(error).toBeNull();
    const bytes = Buffer.from(await file!.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(1000);
    expect(bytes.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("lets the employee see their offer and not another employee's", async () => {
    const mine = await listOffersWith(a.client, a.id);
    expect(mine.map((o) => o.id)).toEqual([offerId]);
    expect(mine[0]).toMatchObject({ status: "issued", currentVersionNo: 1 });
    expect(mine[0]!.currentDocumentVersionId).toBeTruthy();
    expect((await listOffersWith(b.client, a.id)).length).toBe(0);
    expect((await listOffersWith(b.client, b.id)).length).toBe(0);
  });

  it("re-issues an edited draft as version 2 of the same document", async () => {
    const saved = await saveOfferDraftWith(deps(), offerId, "# Offer\n\nSecond version for {{employee_name}}.");
    expect(saved.ok).toBe(true);
    const res = await issueOfferWith(deps(), admin, offerId);
    expect(res.ok).toBe(true);
    const { data: versions } = await db
      .from("offer_letter_versions")
      .select("id, version_no, body_md, document_version_id")
      .eq("offer_id", offerId)
      .order("version_no");
    expect(versions!.map((v) => v.version_no)).toEqual([1, 2]);
    expect(versions![1]!.body_md).toContain("Second version for Offer Tester a.");
    v2 = versions![1]!.id;
    const { data: dv } = await db
      .from("employee_document_versions")
      .select("document_id, version_no")
      .eq("id", versions![1]!.document_version_id)
      .single();
    expect(dv).toEqual({ document_id: documentId, version_no: 2 });
    const { data: offer } = await db.from("offer_letters").select("current_version_id").eq("id", offerId).single();
    expect(offer!.current_version_id).toBe(v2);
  });

  it("refuses a response to a superseded version, then accepts the latest", async () => {
    const stale = await respondToOfferWith(a.client, offerId, v1, true);
    expect(stale.ok).toBe(false);
    expect(!stale.ok && stale.error).toContain("has been updated");

    const ok = await respondToOfferWith(a.client, offerId, v2, true);
    expect(ok.ok).toBe(true);
    const { data: offer } = await db.from("offer_letters").select("*").eq("id", offerId).single();
    expect(offer).toMatchObject({ status: "accepted", responded_version_id: v2 });
    expect(offer!.responded_at).toBeTruthy();
  });

  it("freezes an answered offer: no re-issue, no draft edits, no second answer", async () => {
    const res = await issueOfferWith(deps(), admin, offerId);
    expect(res).toEqual({ ok: false, error: "This offer has already been answered." });
    const { data: versions } = await db.from("offer_letter_versions").select("id").eq("offer_id", offerId);
    expect(versions!.length).toBe(2);
    expect(await saveOfferDraftWith(deps(), offerId, "changed")).toEqual({
      ok: false,
      error: "This offer has already been answered.",
    });
    const again = await respondToOfferWith(a.client, offerId, v2, false);
    expect(again.ok).toBe(false);
  });

  it("does not let another employee respond to someone else's offer", async () => {
    const res = await respondToOfferWith(b.client, offerId, v2, false);
    expect(res.ok).toBe(false);
  });
});

describe("issue status guard", () => {
  it("refuses to issue to a suspended employee", async () => {
    const res = await createOfferDraftWith(deps(), admin, b.id);
    const offerId = res.offerId!;
    offerIds.push(offerId);
    await db.from("app_users").update({ status: "suspended", status_before_suspension: "active" }).eq("id", b.id);
    try {
      expect(await issueOfferWith(deps(), admin, offerId)).toEqual({
        ok: false,
        error: "Offers can't be issued to suspended or archived employees.",
      });
      const { data: versions } = await db.from("offer_letter_versions").select("id").eq("offer_id", offerId);
      expect(versions).toEqual([]);
    } finally {
      await db.from("app_users").update({ status: "active", status_before_suspension: null }).eq("id", b.id);
    }
  });
});

describe("failed issue clean-up", () => {
  it("leaves no new document version, version row or object when the offer update is refused", async () => {
    const res = await createOfferDraftWith(deps(), admin, b.id);
    const offerId = res.offerId!;
    offerIds.push(offerId);
    // A user client whose offer update always fails stands in for the trigger firing late.
    const failing = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "from") return Reflect.get(target, prop, receiver);
        return (table: string) => {
          const builder = target.from(table as "offer_letters");
          if (table !== "offer_letters") return builder;
          return new Proxy(builder, {
            get(t, p, r) {
              if (p === "update") {
                return () => ({
                  eq: () => ({
                    select: async () => ({ data: null, error: { code: "P0001", message: "This offer has already been answered." } }),
                  }),
                });
              }
              return Reflect.get(t, p, r);
            },
          });
        };
      },
    }) as SupabaseClient<Database>;
    const out = await issueOfferWith({ ...deps(), user: failing }, admin, offerId);
    expect(out).toEqual({ ok: false, error: "This offer has already been answered." });

    const { data: versions } = await db.from("offer_letter_versions").select("id").eq("offer_id", offerId);
    expect(versions).toEqual([]);
    const { data: docs } = await db.from("employee_documents").select("id").eq("employee_id", b.id);
    expect(docs).toEqual([]);
    const { data: offer } = await db.from("offer_letters").select("status").eq("id", offerId).single();
    expect(offer!.status).toBe("draft");
    const { data: listed } = await db.storage.from("hr-documents").list(`${b.id}`);
    expect(listed ?? []).toEqual([]);
  });
});

describe("offer templates", () => {
  it("creates, updates and defaults templates; rejects unknown fields and duplicate names", async () => {
    const name = `Template ${tag}`;
    const made = await saveOfferTemplateWith(db, null, name, "# Hi {{employee_name}}");
    expect(made.ok).toBe(true);
    const { data: row } = await db.from("offer_letter_templates").select("id").eq("name", name).single();
    templateIds.push(row!.id);

    expect((await saveOfferTemplateWith(db, null, name, "x")).ok).toBe(false);
    expect((await saveOfferTemplateWith(db, null, "   ", "x")).ok).toBe(false);
    expect((await saveOfferTemplateWith(db, null, "n".repeat(121), "x")).ok).toBe(false);
    expect((await saveOfferTemplateWith(db, null, `Big ${tag}`, "x".repeat(20001))).ok).toBe(false);
    const unknown = await saveOfferTemplateWith(db, row!.id, name, "{{nope}}");
    expect(!unknown.ok && unknown.error).toContain("{{nope}}");
    expect((await saveOfferTemplateWith(db, row!.id, name, "# Updated")).ok).toBe(true);

    const { data: before } = await db.from("offer_letter_templates").select("id").eq("is_default", true).eq("agreement_type", "offer_letter").single();
    try {
      expect((await setDefaultOfferTemplateWith(db, row!.id)).ok).toBe(true);
      const { data: defaults } = await db.from("offer_letter_templates").select("id").eq("is_default", true).eq("agreement_type", "offer_letter");
      expect(defaults!.map((d) => d.id)).toEqual([row!.id]);
    } finally {
      await setDefaultOfferTemplateWith(db, before!.id);
    }
  });
});

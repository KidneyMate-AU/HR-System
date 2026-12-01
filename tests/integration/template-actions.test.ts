import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/database.types";
import { DEFAULT_EMAIL_TEMPLATES } from "@/lib/email/templates";
import { finalizeUpload, prepareUpload, type Actor } from "@/lib/documents/service";
import { getLogoDataUrlWith, removeLogoWith } from "@/lib/settings/logo-service";
import { resetEmailTemplateWith, updateEmailTemplateWith } from "@/lib/settings/template-service";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// 1x1 PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

let employee: SupabaseClient<Database>;
let adminActor: Actor;
let originalLogo: string | null;
const original: Record<string, { subject: string; body_md: string }> = {};

beforeAll(async () => {
  const { data: admin } = await db.from("app_users").select("id").eq("role", "admin").eq("status", "active").limit(1).single();
  adminActor = { id: admin!.id, role: "admin", status: "active" };
  const { data: rows } = await db.from("email_templates").select("key, subject, body_md");
  for (const r of rows ?? []) original[r.key] = { subject: r.subject, body_md: r.body_md };
  originalLogo = (await db.from("org_settings").select("logo_path").single()).data!.logo_path;
  employee = createClient<Database>(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await employee.auth.signInWithPassword({
    email: "john.smith@kidneymate.test",
    password: "DevEmployeePassword!1",
  });
  if (error) throw error;
});

afterAll(async () => {
  for (const [key, v] of Object.entries(original)) await db.from("email_templates").update(v).eq("key", key);
  await removeLogoWith(db);
  if (originalLogo) await db.from("org_settings").update({ logo_path: originalLogo }).eq("id", true);
});

describe("email templates", () => {
  it("persists an updated subject", async () => {
    const subject = `Welcome ${randomUUID().slice(0, 6)} {{org_name}}`;
    const res = await updateEmailTemplateWith(db, "account_activation", subject, "Hi {{employee_name}} {{activation_link}}");
    expect(res).toEqual({ ok: true });
    const { data } = await db.from("email_templates").select("subject").eq("key", "account_activation").single();
    expect(data?.subject).toBe(subject);
  });

  it("rejects an unknown merge field", async () => {
    const res = await updateEmailTemplateWith(db, "account_activation", "Hello", "Your pay: {{salary}}");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.startsWith("Unknown field {{salary}}")).toBe(true);
      expect(res.error).toContain("Available:");
    }
  });

  it("refuses a body without its link field", async () => {
    const cases = [
      ["account_activation", "activation_link"],
      ["password_reset", "reset_link"],
      ["offer_letter_issued", "offer_link"],
      ["agreement_issued", "agreement_link"],
    ] as const;
    for (const [key, field] of cases) {
      const before = await db.from("email_templates").select("subject, body_md").eq("key", key).single();
      const res = await updateEmailTemplateWith(db, key, "Hello", "Hi {{employee_name}}, no link here.");
      expect(res).toEqual({ ok: false, error: `This template must include {{${field}}}.` });
      const after = await db.from("email_templates").select("subject, body_md").eq("key", key).single();
      expect(after.data).toEqual(before.data);
    }
    // Reset restores a default, which carries the field.
    expect(await resetEmailTemplateWith(db, "password_reset")).toEqual({ ok: true });
  });

  it("rejects an empty or oversized subject and body", async () => {
    expect((await updateEmailTemplateWith(db, "password_reset", "", "x")).ok).toBe(false);
    expect((await updateEmailTemplateWith(db, "password_reset", "x".repeat(201), "x")).ok).toBe(false);
    expect((await updateEmailTemplateWith(db, "password_reset", "x", "")).ok).toBe(false);
    expect((await updateEmailTemplateWith(db, "password_reset", "x", "x".repeat(10001))).ok).toBe(false);
  });

  it("reset restores the default", async () => {
    await updateEmailTemplateWith(db, "offer_letter_issued", "Custom", "Custom body {{employee_name}} {{offer_link}}");
    expect(await resetEmailTemplateWith(db, "offer_letter_issued")).toEqual({ ok: true });
    const { data } = await db.from("email_templates").select("subject, body_md").eq("key", "offer_letter_issued").single();
    expect(data?.subject).toBe(DEFAULT_EMAIL_TEMPLATES.offer_letter_issued.subject);
    expect(data?.body_md).toBe(DEFAULT_EMAIL_TEMPLATES.offer_letter_issued.body_md);
  });

  it("changes nothing for an employee", async () => {
    const { data } = await employee.from("email_templates").update({ subject: "hacked" }).eq("key", "password_reset").select("key");
    expect(data ?? []).toHaveLength(0);
  });
});

describe("organisation logo", () => {
  async function uploadLogo() {
    const input = { kind: "logo", mimeType: "image/png", sizeBytes: PNG.length, fileName: "logo.png" } as const;
    const prep = await prepareUpload(db, adminActor, input);
    if (!prep.ok) throw new Error(prep.error);
    expect(prep.path).toMatch(/^org\/logo-\d+\.png$/);
    const { error } = await db.storage.from("avatars").uploadToSignedUrl(prep.path!, prep.token!, PNG, { contentType: "image/png" });
    if (error) throw error;
    return prep;
  }

  it("rejects a logo from an employee", async () => {
    const res = await prepareUpload(db, { id: randomUUID(), role: "employee", status: "active" }, {
      kind: "logo",
      mimeType: "image/png",
      sizeBytes: 10,
      fileName: "logo.png",
    });
    expect(res.ok).toBe(false);
  });

  it("uploads, serves as a data URL, replaces and removes", async () => {
    const first = await uploadLogo();
    expect((await finalizeUpload(db, adminActor, first.pendingId!)).ok).toBe(true);
    expect((await db.from("org_settings").select("logo_path").single()).data?.logo_path).toBe(first.path);
    expect(await getLogoDataUrlWith(db)).toMatch(/^data:image\/png;base64,/);

    await new Promise((r) => setTimeout(r, 5));
    const second = await uploadLogo();
    expect((await finalizeUpload(db, adminActor, second.pendingId!)).ok).toBe(true);
    const { data: old } = await db.storage.from("avatars").download(first.path!);
    expect(old).toBeNull();

    expect(await removeLogoWith(db)).toEqual({ ok: true });
    expect((await db.from("org_settings").select("logo_path").single()).data?.logo_path).toBeNull();
    expect(await getLogoDataUrlWith(db)).toBeNull();
    const { data: gone } = await db.storage.from("avatars").download(second.path!);
    expect(gone).toBeNull();
  });
});

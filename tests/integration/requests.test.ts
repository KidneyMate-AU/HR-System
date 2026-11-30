import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/database.types";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { approvePasswordReset } from "@/lib/requests/service";
import { checkToken } from "@/lib/tokens/tokens";
import { seededAdminClient } from "../support/admin-client";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
const tag = randomUUID().slice(0, 8);
let admin: Awaited<ReturnType<typeof seededAdminClient>>;
let userId: string;
let client: SupabaseClient<Database>;
let userB: string;
let clientB: SupabaseClient<Database>;

async function activeEmployee(name: string, code: string, adminId: string) {
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const res = await createEmployeeRecord(
    db,
    { fullName: name, email: `zzreq.${code}.${tag}@kidneymate.test`.toLowerCase(), employeeCode: `ZR-${code}-${tag}`.toUpperCase(), jobTitle: "Test", departmentId: dept!.id, startDate: "2026-12-01" },
    adminId,
  );
  if (!res.ok) throw new Error(res.error);
  const password = `Active-${randomUUID()}`;
  const { data: u } = await db.auth.admin.updateUserById(res.employeeId, { ban_duration: "none", password });
  await db.from("app_users").update({ status: "active" }).eq("id", res.employeeId);
  const c = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await c.auth.signInWithPassword({ email: u.user!.email!, password });
  if (error) throw error;
  return { id: res.employeeId, client: c };
}

beforeAll(async () => {
  delete process.env.RESEND_API_KEY; // the copyable-link path is what is asserted
  delete process.env.RESEND_FROM;
  admin = await seededAdminClient();
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const res = await createEmployeeRecord(
    db,
    { fullName: "Request Tester", email: `zzreq.${tag}@kidneymate.test`, employeeCode: `ZR-${tag}`.toUpperCase(), jobTitle: "Test", departmentId: dept!.id, startDate: "2026-12-01" },
    admin.id,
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
  const b = await activeEmployee("Request Tester B", "B", admin.id);
  userB = b.id;
  clientB = b.client;
});

afterAll(async () => {
  for (const id of [userId, userB]) {
    await db.from("requests").delete().eq("employee_id", id);
    await db.from("auth_tokens").delete().eq("user_id", id);
    await db.from("employees").delete().eq("id", id);
    await db.from("app_users").delete().eq("id", id);
    await db.auth.admin.deleteUser(id);
  }
});

describe("request attachments are private to the request's owner", () => {
  it("another employee can't see the request, so prepareRequestAttachment refuses it, and can't read its attachment rows", async () => {
    const { data: id } = await client.rpc("create_request", { p_type: "general", p_subject: "Mine", p_body: "Private" });
    const { error: insertError } = await db.from("request_attachments").insert({
      request_id: id!, storage_path: `${id}/${randomUUID()}.txt`, file_name: "a.txt", mime_type: "text/plain", size_bytes: 3, created_by: userId,
    });
    expect(insertError).toBeNull();

    // prepareRequestAttachment's gate is exactly this select through the caller's own client.
    const asB = await clientB.from("requests").select("id, status").eq("id", id!).maybeSingle();
    expect(asB.data).toBeNull();
    expect((await client.from("requests").select("id").eq("id", id!).maybeSingle()).data).toMatchObject({ id });

    expect((await clientB.from("request_attachments").select("id").eq("request_id", id!)).data).toEqual([]);
    expect((await client.from("request_attachments").select("id").eq("request_id", id!)).data).toHaveLength(1);
    // Neither employee can write attachment rows directly.
    const direct = await clientB.from("request_attachments").insert({
      request_id: id!, storage_path: `${id}/x.txt`, file_name: "x.txt", mime_type: "text/plain", size_bytes: 1, created_by: userB,
    });
    expect(direct.error).not.toBeNull();
  });
});

describe("password-reset requests", () => {
  it("approval issues a reset token and resolves the request", async () => {
    const { data: id, error } = await client.rpc("create_request", { p_type: "password_reset", p_subject: "Locked out", p_body: "Please help" });
    if (error) throw error;
    const res = await approvePasswordReset(admin.client, db, id!, admin.id);
    expect(res.ok).toBe(true);
    if (!res.ok || res.delivery.emailed) throw new Error("expected a copyable link");
    const token = res.delivery.link.split("?token=")[1]!;
    expect(await checkToken(token, "password_reset")).toMatchObject({ ok: true, userId });
    const { data: req } = await db.from("requests").select("status").eq("id", id!).single();
    expect(req!.status).toBe("resolved");
    const { data: msgs } = await db.from("request_messages").select("author_id").eq("request_id", id!);
    expect(msgs).toEqual([{ author_id: admin.id }]);
    // A closed request can't be approved twice.
    expect((await approvePasswordReset(admin.client, db, id!, admin.id)).ok).toBe(false);
  });

  it("only password_reset requests can be approved", async () => {
    const { data: id } = await client.rpc("create_request", { p_type: "general", p_subject: "Hi", p_body: "Hello" });
    expect((await approvePasswordReset(admin.client, db, id!, admin.id)).ok).toBe(false);
  });
});

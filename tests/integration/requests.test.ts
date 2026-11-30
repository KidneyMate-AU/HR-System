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
});

afterAll(async () => {
  await db.from("requests").delete().eq("employee_id", userId);
  await db.from("auth_tokens").delete().eq("user_id", userId);
  await db.from("employees").delete().eq("id", userId);
  await db.from("app_users").delete().eq("id", userId);
  await db.auth.admin.deleteUser(userId);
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

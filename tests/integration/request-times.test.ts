import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CurrentAppUser } from "@/lib/auth/guards";
import type { Database } from "@/lib/database.types";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { createRequest } from "@/lib/requests/actions";
import { seededAdminClient } from "../support/admin-client";
import { deleteEmployees } from "../support/cleanup";
import { localServiceClient } from "../support/local-supabase";

// The action runs as a signed-in Melbourne employee: their own client, their own guard result.
const session = vi.hoisted(() => ({ user: null as unknown, client: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/guards", () => ({ requireEmployee: async () => session.user, getCurrentAppUser: async () => session.user }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => session.client }));

const db = localServiceClient();
const tag = randomUUID().slice(0, 8);
let userId: string;

beforeAll(async () => {
  const admin = await seededAdminClient();
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const res = await createEmployeeRecord(
    db,
    { fullName: "Zone Tester", email: `zzzone.${tag}@kidneymate.test`, employeeCode: `ZZ-${tag}`.toUpperCase(), jobTitle: "Test", departmentId: dept!.id, startDate: "2026-12-01" },
    admin.id,
  );
  if (!res.ok) throw new Error(res.error);
  userId = res.employeeId;
  const password = `Active-${randomUUID()}`;
  const { data: u } = await db.auth.admin.updateUserById(userId, { ban_duration: "none", password });
  await db.from("app_users").update({ status: "active", display_tz: "Australia/Melbourne" }).eq("id", userId);
  const client: SupabaseClient<Database> = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email: u.user!.email!, password });
  if (error) throw error;
  session.client = client;
  session.user = { id: userId, role: "employee", username: "zone", fullName: "Zone Tester", status: "active", displayTz: "Australia/Melbourne", email: u.user!.email! } satisfies CurrentAppUser;
});

afterAll(async () => {
  const { data: reqs } = await db.from("requests").select("id").eq("employee_id", userId);
  for (const r of reqs ?? []) await db.from("notifications").delete().like("dedupe_key", `request:${r.id}:%`);
  await db.from("requests").delete().eq("employee_id", userId);
  await deleteEmployees(db, [userId]);
});

describe("createRequest", () => {
  it("stores claimed times entered in the requester's zone as the right UTC instants", async () => {
    const res = await createRequest({
      type: "attendance_correction", subject: "Forgot to clock on", body: "I started at 9",
      workDate: "2026-11-05", requestedStart: "2026-11-05T09:00", requestedEnd: "2026-11-05T17:30",
    });
    expect(res).toMatchObject({ ok: true });
    const { data } = await db.from("requests").select("requested_start, requested_end").eq("id", res.id!).single();
    // Melbourne is UTC+11 (daylight time) in November.
    expect(new Date(data!.requested_start!).toISOString()).toBe("2026-11-04T22:00:00.000Z");
    expect(new Date(data!.requested_end!).toISOString()).toBe("2026-11-05T06:30:00.000Z");
  });
});

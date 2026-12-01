import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import type { Database } from "@/lib/database.types";
import { seededAdminClient } from "../support/admin-client";
import { deleteEmployees } from "../support/cleanup";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
const tag = randomUUID().slice(0, 8);
const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:55322/postgres";
const PASSWORD = `Pw-${tag}-Aa1!x`;
const ids: string[] = [];

async function contractor(name: string) {
  const admin = await seededAdminClient();
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const email = `zzstmt.${name}.${tag}@kidneymate.test`;
  const res = await createEmployeeRecord(
    db,
    { fullName: `Stmt ${name}`, email, employeeCode: `ZS-${name}-${tag}`.toUpperCase().slice(0, 20), jobTitle: "Test", departmentId: dept!.id, startDate: "2026-01-01" },
    admin.id,
  );
  if (!res.ok) throw new Error(res.error);
  ids.push(res.employeeId);
  await db.auth.admin.updateUserById(res.employeeId, { ban_duration: "none", password: PASSWORD });
  await db.from("app_users").update({ status: "active" }).eq("id", res.employeeId);
  await db.from("employees").update({ engagement_type: "contractor" }).eq("id", res.employeeId);
  const { error } = await db.from("service_fee_terms").insert({
    employee_id: res.employeeId, effective_from: "2026-01-01", method: "proportional_monthly", monthly_fee: "25000", currency: "BDT",
    monthly_target_hours: "160", target_basis: "fixed", reason: "Test terms",
  } as never);
  if (error) throw error;
  const c = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { error: e2 } = await c.auth.signInWithPassword({ email, password: PASSWORD });
  if (e2) throw e2;
  return { id: res.employeeId, client: c };
}

const statement = (c: Awaited<ReturnType<typeof contractor>>["client"], emp: string) =>
  c.rpc("service_statement", { p_employee: emp, p_start: "2026-11-01", p_end: "2026-11-30" });

let a: Awaited<ReturnType<typeof contractor>>;
let b: Awaited<ReturnType<typeof contractor>>;

beforeAll(async () => {
  a = await contractor("a");
  b = await contractor("b");
  const { data: day } = await db.from("attendance_days").insert({ employee_id: a.id, work_date: "2026-11-03", status: "approved", needs_evaluation: false }).select("employee_id").single();
  expect(day).not.toBeNull();
  await setNet(480);
});

async function setNet(net: number) {
  const { data: v, error } = await db
    .from("attendance_day_versions")
    .insert({ employee_id: a.id, work_date: "2026-11-03", net_min: net, break_min: 30, status: "approved" } as never)
    .select("id")
    .single();
  if (error) throw error;
  await db.from("attendance_days").update({ current_version_id: v.id }).eq("employee_id", a.id).eq("work_date", "2026-11-03");
}

afterAll(async () => {
  const list = `'{${ids.join(",")}}'::uuid[]`;
  execFileSync("psql", [DB_URL, "-q", "-c", `set session_replication_role = replica;
    delete from public.service_fee_terms where employee_id = any(${list});
    delete from public.attendance_days where employee_id = any(${list});
    delete from public.attendance_day_versions where employee_id = any(${list});`], { stdio: "pipe" });
  await deleteEmployees(db, ids);
});

describe("service statement access", () => {
  it("a contractor reads their own statement", async () => {
    const { data, error } = await statement(a.client, a.id);
    expect(error).toBeNull();
    expect((data as { total: string }).total).toBe("1250.00");
  });

  it("a contractor cannot read another contractor's statement", async () => {
    const { error } = await statement(b.client, a.id);
    expect(error?.code).toBe("42501");
  });

  it("an approved correction changes the next estimate", async () => {
    await setNet(960);
    const { data } = await statement(a.client, a.id);
    expect((data as { total: string }).total).toBe("2500.00");
  });
});

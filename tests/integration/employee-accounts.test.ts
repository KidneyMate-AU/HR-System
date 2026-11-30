import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changeAccountStatus,
  createEmployeeRecord,
  resendActivationLink,
  sendPasswordResetLink,
  type LinkDelivery,
} from "@/lib/employees/account-service";
import { updateEmploymentRecord } from "@/lib/employees/details-service";
import { checkToken } from "@/lib/tokens/tokens";
import { seededAdminClient } from "../support/admin-client";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
let adminUser: Awaited<ReturnType<typeof seededAdminClient>>;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const tag = randomUUID().slice(0, 8);
const created = new Set<string>();
let departmentId: string;
let adminId: string;

function anonClient() {
  return createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
}

function input(name: string, suffix: string) {
  return {
    fullName: name,
    email: `zzemp.${tag}.${suffix}@kidneymate.test`,
    employeeCode: `ZZ-${tag}-${suffix}`.slice(0, 20).toUpperCase(),
    jobTitle: "Test Role",
    departmentId,
    startDate: "2026-12-01",
  };
}

async function create(name: string, suffix: string) {
  const res = await createEmployeeRecord(db, input(name, suffix), adminId);
  if (!res.ok) throw new Error(`create failed: ${res.error}`);
  created.add(res.employeeId);
  return res;
}

function linkToken(delivery: LinkDelivery | undefined, path: string): string {
  if (!delivery || delivery.emailed) throw new Error("expected a copyable link");
  const prefix = `${process.env.NEXT_PUBLIC_STAFF_ORIGIN}${path}?token=`;
  expect(delivery.link.startsWith(prefix)).toBe(true);
  return delivery.link.slice(prefix.length);
}

async function statusOf(id: string) {
  const { data, error } = await db
    .from("app_users")
    .select("status, status_before_suspension")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

async function makeActive(id: string): Promise<{ email: string; password: string }> {
  const password = `Active-${randomUUID()}`;
  const { data, error } = await db.auth.admin.updateUserById(id, { ban_duration: "none", password });
  if (error) throw error;
  const { error: e2 } = await db.from("app_users").update({ status: "active" }).eq("id", id);
  if (e2) throw e2;
  return { email: data.user.email!, password };
}

beforeAll(async () => {
  // Never send real email from tests: the copyable-link path is what is asserted.
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM;
  const { data: dept, error } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  if (error) throw error;
  departmentId = dept.id;
  adminUser = await seededAdminClient();
  adminId = adminUser.id;
});

afterAll(async () => {
  for (const id of created) {
    await db.from("auth_tokens").delete().eq("user_id", id);
    await db.from("employees").delete().eq("id", id);
    await db.from("app_users").delete().eq("id", id);
    await db.auth.admin.deleteUser(id);
  }
  // Departments made here: un-archive (restore), then remove once no employee uses them.
  for (const id of createdDepartments) {
    await db.from("departments").update({ archived_at: null }).eq("id", id);
    await db.from("departments").delete().eq("id", id);
  }
});

const createdDepartments: string[] = [];

async function createDepartment(suffix: string, archived: boolean): Promise<string> {
  const { data, error } = await db
    .from("departments")
    .insert({ name: `ZZEmp-${tag}-${suffix}`, archived_at: archived ? new Date().toISOString() : null })
    .select("id")
    .single();
  if (error) throw error;
  createdDepartments.push(data.id);
  return data.id;
}

describe("updateEmploymentRecord", () => {
  const details = {
    jobTitle: "Senior Role",
    employmentType: "full_time",
    startDate: "2026-12-01",
    weeklyHours: "38",
    compensationAmount: "90000",
    compensationCurrency: "AUD",
    compensationPeriod: "annual",
    probationMonths: "6",
  };

  it("keeps an employee in their now-archived department, but won't move them into another", async () => {
    const home = await createDepartment("home", false);
    const res = await createEmployeeRecord(db, { ...input("Dept Person", "o"), departmentId: home }, adminId);
    if (!res.ok) throw new Error(res.error);
    created.add(res.employeeId);
    await db.from("departments").update({ archived_at: new Date().toISOString() }).eq("id", home);

    expect(await updateEmploymentRecord(db, res.employeeId, { ...details, departmentId: home })).toEqual({
      ok: true,
    });
    const { data: emp } = await db.from("employees").select("job_title, department_id").eq("id", res.employeeId).single();
    expect(emp).toEqual({ job_title: "Senior Role", department_id: home });

    const other = await createDepartment("other", true);
    const moved = await updateEmploymentRecord(db, res.employeeId, { ...details, departmentId: other });
    expect(moved).toMatchObject({ ok: false, fieldErrors: { departmentId: "Choose a department." } });
    expect((await db.from("employees").select("department_id").eq("id", res.employeeId).single()).data).toEqual({
      department_id: home,
    });

    // Restore the department; moving into an active one works.
    await db.from("departments").update({ archived_at: null }).eq("id", other);
    expect(await updateEmploymentRecord(db, res.employeeId, { ...details, departmentId: other })).toEqual({
      ok: true,
    });
  });
});

describe("createEmployeeRecord", () => {
  it("creates an invited, banned employee with an activation link", async () => {
    const res = await create("Test Person", "a");
    const { data: row } = await db
      .from("app_users")
      .select("username, role, status, full_name")
      .eq("id", res.employeeId)
      .single();
    expect(row?.username).toMatch(/^TestPerson\d*$/);
    expect(row).toMatchObject({ role: "employee", status: "invited", full_name: "Test Person" });

    const { data: emp } = await db.from("employees").select("employee_code, job_title").eq("id", res.employeeId).single();
    expect(emp).toEqual({ employee_code: `ZZ-${tag}-A`.toUpperCase(), job_title: "Test Role" });

    const token = linkToken(res.delivery, "/activate");
    const check = await checkToken(token, "activation");
    expect(check).toMatchObject({ ok: true, userId: res.employeeId });

    // The username is the initial password, but the account is banned until activation.
    const { data: authUser } = await db.auth.admin.getUserById(res.employeeId);
    expect(new Date(authUser.user!.banned_until!).getTime()).toBeGreaterThan(Date.now() + 365 * 86400_000);
    const signIn = await anonClient().auth.signInWithPassword({
      email: input("x", "a").email,
      password: row!.username,
    });
    expect(signIn.error).not.toBeNull();
    expect(signIn.data.session).toBeNull();
  });

  it("rejects a duplicate email and leaves nothing behind", async () => {
    await create("Dup Email", "b");
    const res = await createEmployeeRecord(db, { ...input("Dup Email Two", "b"), employeeCode: `ZZ-${tag}-B2` }, adminId);
    expect(res).toMatchObject({ ok: false, error: "An account with that email already exists." });
    const { count } = await db
      .from("employees")
      .select("id", { count: "exact", head: true })
      .eq("employee_code", `ZZ-${tag}-B2`.toUpperCase());
    expect(count).toBe(0);
  });

  it("rejects a duplicate employee code without creating an auth user", async () => {
    await create("Dup Code", "c");
    const dup = { ...input("Dup Code Two", "c"), email: `zzemp.${tag}.c2@kidneymate.test` };
    const res = await createEmployeeRecord(db, dup, adminId);
    expect(res).toMatchObject({ ok: false, error: "That employee ID is already in use." });
    const { data } = await db.auth.admin.listUsers({ perPage: 1000 });
    expect(data.users.some((u) => u.email === dup.email)).toBe(false);
  });

  it("rejects a name without English letters", async () => {
    const res = await createEmployeeRecord(db, { ...input("李小龍", "d") }, adminId);
    expect(res).toMatchObject({
      ok: false,
      error: "Enter the name using English letters (A–Z) so a username can be created.",
    });
  });

  it("creates an account for a short name (the banned password is never usable)", async () => {
    const res = await createEmployeeRecord(db, input("Al Bo", "l"), adminId);
    if (res.ok) created.add(res.employeeId);
    expect(res.ok).toBe(true);
  });

  it("returns field errors for invalid input", async () => {
    const res = await createEmployeeRecord(db, { ...input("Bad Code", "e"), employeeCode: "emp 1" }, adminId);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fieldErrors?.employeeCode).toBeTruthy();
  });
});

describe("activation and reset links", () => {
  it("resends activation only to invited accounts, superseding the earlier link", async () => {
    const res = await create("Resend Person", "f");
    const first = linkToken(res.delivery, "/activate");
    const again = await resendActivationLink(db, res.employeeId, adminId);
    expect(again.ok).toBe(true);
    const second = linkToken(again.ok ? again.delivery : undefined, "/activate");
    expect(await checkToken(first, "activation")).toEqual({ ok: false });
    expect((await checkToken(second, "activation")).ok).toBe(true);

    const reset = await sendPasswordResetLink(db, res.employeeId, adminId);
    expect(reset.ok).toBe(false);
  });

  it("sends a password reset link to an active account, but no activation link", async () => {
    const res = await create("Reset Person", "g");
    await makeActive(res.employeeId);
    const reset = await sendPasswordResetLink(db, res.employeeId, adminId);
    expect(reset.ok).toBe(true);
    const token = linkToken(reset.ok ? reset.delivery : undefined, "/reset-password");
    expect(await checkToken(token, "password_reset")).toMatchObject({ ok: true, userId: res.employeeId });
    expect((await resendActivationLink(db, res.employeeId, adminId)).ok).toBe(false);
  });

  it("refuses unknown employees", async () => {
    expect((await resendActivationLink(db, randomUUID(), adminId)).ok).toBe(false);
    expect((await sendPasswordResetLink(db, adminId, adminId)).ok).toBe(false);
  });
});

describe("changeAccountStatus", () => {
  it("suspends an active employee, ending their session, and restores them", async () => {
    const res = await create("Suspend Person", "h");
    const creds = await makeActive(res.employeeId);
    const staff = anonClient();
    const { error: signInError } = await staff.auth.signInWithPassword(creds);
    expect(signInError).toBeNull();

    expect(await changeAccountStatus(db, res.employeeId, "suspended", adminUser.client)).toEqual({ ok: true });
    expect(await statusOf(res.employeeId)).toEqual({ status: "suspended", status_before_suspension: "active" });

    const refreshed = await staff.auth.refreshSession();
    expect(refreshed.error).not.toBeNull();
    expect((await anonClient().auth.signInWithPassword(creds)).error).not.toBeNull();

    expect(await changeAccountStatus(db, res.employeeId, "restore", adminUser.client)).toEqual({ ok: true });
    expect(await statusOf(res.employeeId)).toEqual({ status: "active", status_before_suspension: null });
    const again = await anonClient().auth.signInWithPassword(creds);
    expect(again.error).toBeNull();
    expect(again.data.session).not.toBeNull();
  });

  it("restores a suspended onboarding employee to onboarding", async () => {
    const res = await create("Onboard Suspend", "i");
    await makeActive(res.employeeId);
    await db.from("app_users").update({ status: "onboarding" }).eq("id", res.employeeId);
    expect(await changeAccountStatus(db, res.employeeId, "suspended", adminUser.client)).toEqual({ ok: true });
    expect(await changeAccountStatus(db, res.employeeId, "restore", adminUser.client)).toEqual({ ok: true });
    expect((await statusOf(res.employeeId)).status).toBe("onboarding");
  });

  it("records the admin as the actor of a status change and of token issue", async () => {
    const res = await create("Audit Actor", "q");
    await makeActive(res.employeeId);
    const reset = await sendPasswordResetLink(db, res.employeeId, adminId);
    const token = linkToken(reset.ok ? reset.delivery : undefined, "/reset-password");
    expect(await changeAccountStatus(db, res.employeeId, "suspended", adminUser.client)).toEqual({ ok: true });
    const { data: changes } = await db
      .from("audit_log")
      .select("actor_id, changes")
      .eq("entity_type", "app_users")
      .eq("entity_id", res.employeeId)
      .eq("action", "UPDATE");
    expect(changes?.some((r) => r.actor_id === adminId && (r.changes as { new?: { status?: string } }).new?.status === "suspended")).toBe(true);

    const { data: issued } = await db
      .from("audit_log")
      .select("actor_id, changes")
      .eq("entity_type", "auth_tokens")
      .eq("entity_id", res.employeeId)
      .eq("action", "token_issued");
    expect(issued?.length).toBeGreaterThanOrEqual(2); // the activation link at creation, then the reset
    expect(issued?.every((r) => r.actor_id === adminId)).toBe(true);
    expect(issued?.some((r) => (r.changes as { kind?: string }).kind === "password_reset")).toBe(true);
    expect(JSON.stringify(issued)).not.toContain(token);
  });

  it("archives an account for good", async () => {
    const res = await create("Archive Person", "j");
    const creds = await makeActive(res.employeeId);
    expect(await changeAccountStatus(db, res.employeeId, "archived", adminUser.client)).toEqual({ ok: true });
    expect((await statusOf(res.employeeId)).status).toBe("archived");
    expect((await anonClient().auth.signInWithPassword(creds)).error).not.toBeNull();

    expect(await changeAccountStatus(db, res.employeeId, "restore", adminUser.client)).toEqual({
      ok: false,
      error: "Archived accounts can't be restored.",
    });
    expect((await changeAccountStatus(db, res.employeeId, "suspended", adminUser.client)).ok).toBe(false);
    expect((await changeAccountStatus(db, res.employeeId, "active", adminUser.client)).ok).toBe(false);
    expect((await statusOf(res.employeeId)).status).toBe("archived");
  });

  it("voids an invited employee's activation link on archive", async () => {
    const res = await create("Archive Invited", "m");
    const token = linkToken(res.delivery, "/activate");
    expect((await checkToken(token, "activation")).ok).toBe(true);
    expect(await changeAccountStatus(db, res.employeeId, "archived", adminUser.client)).toEqual({ ok: true });
    expect(await checkToken(token, "activation")).toEqual({ ok: false });
  });

  it("voids an outstanding reset link on suspension", async () => {
    const res = await create("Suspend Reset", "n");
    await makeActive(res.employeeId);
    const reset = await sendPasswordResetLink(db, res.employeeId, adminId);
    const token = linkToken(reset.ok ? reset.delivery : undefined, "/reset-password");
    expect((await checkToken(token, "password_reset")).ok).toBe(true);
    expect(await changeAccountStatus(db, res.employeeId, "suspended", adminUser.client)).toEqual({ ok: true });
    expect(await checkToken(token, "password_reset")).toEqual({ ok: false });
  });

  it("does not activate an invited account, or an onboarding one before submission", async () => {
    const res = await create("Activate Person", "k");
    expect((await changeAccountStatus(db, res.employeeId, "active", adminUser.client)).ok).toBe(false);
    expect((await statusOf(res.employeeId)).status).toBe("invited");
    expect((await changeAccountStatus(db, res.employeeId, "suspended", adminUser.client)).ok).toBe(false);
    expect((await changeAccountStatus(db, res.employeeId, "restore", adminUser.client)).ok).toBe(false);

    await db.from("app_users").update({ status: "onboarding" }).eq("id", res.employeeId);
    expect((await changeAccountStatus(db, res.employeeId, "active", adminUser.client)).ok).toBe(false);

    await db.from("employees").update({ onboarding_submitted_at: new Date().toISOString() }).eq("id", res.employeeId);
    expect(await changeAccountStatus(db, res.employeeId, "active", adminUser.client)).toEqual({ ok: true });
    expect((await statusOf(res.employeeId)).status).toBe("active");
  });

  it("never touches an admin account", async () => {
    expect((await changeAccountStatus(db, adminId, "suspended", adminUser.client)).ok).toBe(false);
    expect((await statusOf(adminId)).status).toBe("active");
  });
});

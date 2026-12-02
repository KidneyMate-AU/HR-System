import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  completeActivation,
  completePasswordReset,
  isActivationLinkUsable,
  isResetLinkUsable,
  PASSWORDS_DONT_MATCH,
  USERNAME_MISMATCH,
} from "@/lib/auth/activation-service";
import { changeAccountStatus, createEmployeeRecord } from "@/lib/employees/account-service";
import { checkToken, INVALID_LINK_MESSAGE, issueToken } from "@/lib/tokens/tokens";
import { seededAdminClient } from "../support/admin-client";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
let adminUser: Awaited<ReturnType<typeof seededAdminClient>>;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const tag = randomUUID().slice(0, 8);
const created = new Set<string>();
const GOOD_PASSWORD = "correct horse battery staple";
let departmentId: string;
let adminId: string;

const INVALID = { ok: false, error: INVALID_LINK_MESSAGE };

function anonClient() {
  return createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
}

type Employee = { id: string; email: string; username: string };

async function createInvited(name: string, suffix: string): Promise<Employee> {
  const email = `zzact.${tag}.${suffix}@kidneymate.test`;
  const res = await createEmployeeRecord(
    db,
    {
      fullName: name,
      email,
      employeeCode: `ZA-${tag}-${suffix}`.slice(0, 20).toUpperCase(),
      jobTitle: "Test Role",
      departmentId,
      startDate: "2026-12-01",
    },
    adminId,
  );
  if (!res.ok) throw new Error(`create failed: ${res.error}`);
  created.add(res.employeeId);
  const { data, error } = await db.from("app_users").select("username").eq("id", res.employeeId).single();
  if (error) throw error;
  return { id: res.employeeId, email, username: data.username };
}

async function accountOf(id: string) {
  const { data, error } = await db
    .from("app_users")
    .select("status, self_password_changes_used")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

async function canSignIn(email: string, password: string): Promise<boolean> {
  const { error } = await anonClient().auth.signInWithPassword({ email, password });
  return !error;
}

async function activate(employee: Employee, password = GOOD_PASSWORD) {
  const { token } = await issueToken(employee.id, "activation", adminId);
  const res = await completeActivation({ token, username: employee.username, password, confirmPassword: password });
  if (!res.ok) throw new Error(`activation failed: ${res.error}`);
}

beforeAll(async () => {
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
});

describe("completeActivation", () => {
  it("sets the password, lifts the ban, uses the one self-service change and moves to onboarding", async () => {
    const emp = await createInvited("Activ Ated", "a");
    const { token } = await issueToken(emp.id, "activation", adminId);
    expect(await isActivationLinkUsable(token)).toBe(true);

    const res = await completeActivation({
      token,
      username: emp.username.toUpperCase(),
      password: GOOD_PASSWORD,
      confirmPassword: GOOD_PASSWORD,
    });
    expect(res).toEqual({ ok: true, email: emp.email });
    expect(await accountOf(emp.id)).toEqual({ status: "onboarding", self_password_changes_used: 1 });
    expect(await canSignIn(emp.email, GOOD_PASSWORD)).toBe(true);
    expect(await isActivationLinkUsable(token)).toBe(false);

    // The link is single use.
    expect(
      await completeActivation({ token, username: emp.username, password: GOOD_PASSWORD, confirmPassword: GOOD_PASSWORD }),
    ).toEqual(INVALID);
  });

  it("refuses the wrong username without consuming the link", async () => {
    const emp = await createInvited("Wrong Name", "b");
    const { token } = await issueToken(emp.id, "activation", adminId);
    const res = await completeActivation({
      token,
      username: "SomebodyElse",
      password: GOOD_PASSWORD,
      confirmPassword: GOOD_PASSWORD,
    });
    expect(res).toEqual({ ok: false, error: USERNAME_MISMATCH, fieldErrors: { username: USERNAME_MISMATCH } });
    expect((await checkToken(token, "activation")).ok).toBe(true);
    expect(await accountOf(emp.id)).toEqual({ status: "invited", self_password_changes_used: 0 });
    expect(await canSignIn(emp.email, GOOD_PASSWORD)).toBe(false);
  });

  it("refuses a weak or mismatched password without consuming the link", async () => {
    const emp = await createInvited("Weak Pass", "c");
    const { token } = await issueToken(emp.id, "activation", adminId);

    const short = await completeActivation({ token, username: emp.username, password: "short", confirmPassword: "short" });
    expect(short).toMatchObject({ ok: false, fieldErrors: { password: expect.stringContaining("Use at least 12 characters.") } });

    const withName = `${emp.username}-is-great`;
    const named = await completeActivation({ token, username: emp.username, password: withName, confirmPassword: withName });
    expect(named).toMatchObject({ ok: false, fieldErrors: { password: expect.stringContaining("Don't include your username.") } });

    const mismatch = await completeActivation({
      token,
      username: emp.username,
      password: GOOD_PASSWORD,
      confirmPassword: `${GOOD_PASSWORD}!`,
    });
    expect(mismatch).toMatchObject({ ok: false, fieldErrors: { confirmPassword: PASSWORDS_DONT_MATCH } });

    // Over bcrypt's 72 bytes: refused before the link is spent, never by Supabase after.
    const long = "a".repeat(80);
    const tooLong = await completeActivation({ token, username: emp.username, password: long, confirmPassword: long });
    expect(tooLong).toMatchObject({ ok: false, fieldErrors: { password: "Use a shorter password." } });

    expect((await checkToken(token, "activation")).ok).toBe(true);
    expect(await accountOf(emp.id)).toEqual({ status: "invited", self_password_changes_used: 0 });
    // The same link still works afterwards.
    expect(
      await completeActivation({ token, username: emp.username, password: GOOD_PASSWORD, confirmPassword: GOOD_PASSWORD }),
    ).toEqual({ ok: true, email: emp.email });
  });

  it("refuses a tampered, superseded or wrong-kind link", async () => {
    const emp = await createInvited("Bad Link", "d");
    const { token: first } = await issueToken(emp.id, "activation", adminId);
    const { token: second } = await issueToken(emp.id, "activation", adminId);
    const tampered = `${second.slice(0, -1)}${second.endsWith("A") ? "B" : "A"}`;
    const attempt = (token: string) =>
      completeActivation({ token, username: emp.username, password: GOOD_PASSWORD, confirmPassword: GOOD_PASSWORD });

    expect(await attempt(first)).toEqual(INVALID);
    expect(await attempt(tampered)).toEqual(INVALID);
    expect(await attempt("")).toEqual(INVALID);
    expect(await isActivationLinkUsable(tampered)).toBe(false);

    const { token: reset } = await issueToken(emp.id, "password_reset", adminId);
    expect(await attempt(reset)).toEqual(INVALID);
    expect(await isActivationLinkUsable(reset)).toBe(false);
    expect(await accountOf(emp.id)).toEqual({ status: "invited", self_password_changes_used: 0 });
  });

  it("never activates an archived account, even with a live link", async () => {
    const emp = await createInvited("Arch Ived", "e");
    expect(await changeAccountStatus(db, emp.id, "archived", adminUser.client)).toEqual({ ok: true });
    // Archiving voids outstanding links; issue one afterwards to prove the status guard.
    const { token } = await issueToken(emp.id, "activation", adminId);
    expect(await isActivationLinkUsable(token)).toBe(false);

    const res = await completeActivation({
      token,
      username: emp.username,
      password: GOOD_PASSWORD,
      confirmPassword: GOOD_PASSWORD,
    });
    expect(res).toEqual(INVALID);
    expect((await accountOf(emp.id)).status).toBe("archived");
    expect(await canSignIn(emp.email, GOOD_PASSWORD)).toBe(false);
  });

  it("never activates an account that is already past invited", async () => {
    const emp = await createInvited("Already Done", "f");
    await activate(emp);
    const { token } = await issueToken(emp.id, "activation", adminId);
    const other = "another long passphrase";
    expect(await isActivationLinkUsable(token)).toBe(false);
    expect(
      await completeActivation({ token, username: emp.username, password: other, confirmPassword: other }),
    ).toEqual(INVALID);
    expect(await canSignIn(emp.email, other)).toBe(false);
  });
});

describe("completePasswordReset", () => {
  it("sets the new password and ends every existing session", async () => {
    const emp = await createInvited("Reset Me", "g");
    await activate(emp);

    const device = anonClient();
    const { error: signInError } = await device.auth.signInWithPassword({ email: emp.email, password: GOOD_PASSWORD });
    expect(signInError).toBeNull();

    const { token } = await issueToken(emp.id, "password_reset", adminId);
    expect(await isResetLinkUsable(token)).toBe(true);
    const next = "a brand new passphrase";
    expect(await completePasswordReset({ token, password: next, confirmPassword: next })).toEqual({
      ok: true,
      email: emp.email,
    });

    expect(await canSignIn(emp.email, GOOD_PASSWORD)).toBe(false);
    expect(await canSignIn(emp.email, next)).toBe(true);
    const { error: refreshError } = await device.auth.refreshSession();
    expect(refreshError).not.toBeNull();
    // A reset is not the self-service change, and doesn't move the status.
    expect(await accountOf(emp.id)).toEqual({ status: "onboarding", self_password_changes_used: 1 });
    expect(await completePasswordReset({ token, password: next, confirmPassword: next })).toEqual(INVALID);
  });

  it("refuses a weak password or mismatch without consuming the link", async () => {
    const emp = await createInvited("Reset Weak", "h");
    await activate(emp);
    const { token } = await issueToken(emp.id, "password_reset", adminId);
    const named = `xx${emp.username.toLowerCase()}xx`;
    expect(await completePasswordReset({ token, password: named, confirmPassword: named })).toMatchObject({
      ok: false,
      fieldErrors: { password: expect.stringContaining("Don't include your username.") },
    });
    expect(
      await completePasswordReset({ token, password: "a brand new passphrase", confirmPassword: "different" }),
    ).toMatchObject({ ok: false, fieldErrors: { confirmPassword: PASSWORDS_DONT_MATCH } });
    const long = "a".repeat(80);
    expect(await completePasswordReset({ token, password: long, confirmPassword: long })).toMatchObject({
      ok: false,
      fieldErrors: { password: "Use a shorter password." },
    });
    expect((await checkToken(token, "password_reset")).ok).toBe(true);
  });

  it("refuses invited and suspended accounts and activation links", async () => {
    const invited = await createInvited("Reset Invited", "i");
    const { token: forInvited } = await issueToken(invited.id, "password_reset", adminId);
    expect(await isResetLinkUsable(forInvited)).toBe(false);
    expect(
      await completePasswordReset({ token: forInvited, password: GOOD_PASSWORD, confirmPassword: GOOD_PASSWORD }),
    ).toEqual(INVALID);

    const { token: activation } = await issueToken(invited.id, "activation", adminId);
    expect(
      await completePasswordReset({ token: activation, password: GOOD_PASSWORD, confirmPassword: GOOD_PASSWORD }),
    ).toEqual(INVALID);
    expect((await checkToken(activation, "activation")).ok).toBe(true);

    const suspended = await createInvited("Reset Suspended", "j");
    await activate(suspended);
    expect(await changeAccountStatus(db, suspended.id, "suspended", adminUser.client)).toEqual({ ok: true });
    const { token: forSuspended } = await issueToken(suspended.id, "password_reset", adminId);
    const next = "a brand new passphrase";
    expect(await completePasswordReset({ token: forSuspended, password: next, confirmPassword: next })).toEqual(INVALID);
    expect(await canSignIn(suspended.email, next)).toBe(false);
  });
});

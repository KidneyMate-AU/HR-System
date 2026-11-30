import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config } from "dotenv";
import { expect, type Page } from "@playwright/test";
import { Secret, TOTP } from "otpauth";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { deleteEmployees } from "../tests/support/cleanup";
import { localServiceClient } from "../tests/support/local-supabase";

if (existsSync(".env.local")) config({ path: ".env.local", quiet: true });

export const ADMIN_ORIGIN = process.env.NEXT_PUBLIC_ADMIN_ORIGIN ?? "http://admin.localhost:3000";
export const STAFF_ORIGIN = process.env.NEXT_PUBLIC_STAFF_ORIGIN ?? "http://staff.localhost:3000";

// Local development accounts from supabase/seed.sql.
export const SEED_ADMIN = {
  email: "admin@kidneymate.test",
  password: "DevAdminPassword!1",
  totpSecret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
};
export const SEED_EMPLOYEE_PASSWORD = "DevEmployeePassword!1";
export const SEED_EMPLOYEE_EMAIL = "john.smith@kidneymate.test";

const PERIOD_S = 30;

/** Service-role client; throws unless NEXT_PUBLIC_SUPABASE_URL is a local Supabase. */
export function serviceClient() {
  return localServiceClient();
}

/** Clears the login throttle so repeated runs never lock the suite out. */
export async function resetRateLimits(): Promise<void> {
  const { error } = await serviceClient().from("rate_limits").delete().neq("key", "");
  if (error) throw new Error(`Could not reset rate limits: ${error.message}`);
}

export function totpFor(secret: string, timestamp = Date.now()): string {
  return new TOTP({
    algorithm: "SHA1",
    digits: 6,
    period: PERIOD_S,
    secret: Secret.fromBase32(secret),
  }).generate({ timestamp });
}

// Supabase rejects a TOTP code it has already accepted, so never use one window twice.
// The record lives in a file because Playwright may restart its worker between projects.
// It sits in the gitignored test-results/ directory, so it is scoped to this checkout.
const WINDOW_FILE = path.resolve(import.meta.dirname, "..", "test-results", ".totp-last-window");
const PERIOD_MS = PERIOD_S * 1000;
// A code with less than this left in its window could expire between fill and submit.
const MIN_REMAINING_MS = 2500;

function readLastWindow(): number {
  try {
    const value = Number(readFileSync(WINDOW_FILE, "utf8"));
    return Number.isFinite(value) ? value : -1;
  } catch {
    return -1;
  }
}

function writeLastWindow(window: number): void {
  mkdirSync(path.dirname(WINDOW_FILE), { recursive: true });
  writeFileSync(WINDOW_FILE, String(Math.max(window, readLastWindow())));
}

/**
 * A code from a 30 s window not used before in this checkout's run, with at least
 * MIN_REMAINING_MS left in it. Waits for a later window when needed, then generates
 * the code for the exact moment it checked, so the code always matches the recorded window.
 */
export async function freshTotp(secret: string): Promise<string> {
  const lastUsed = readLastWindow();
  for (;;) {
    const now = Date.now();
    const window = Math.floor(now / PERIOD_MS);
    const remaining = (window + 1) * PERIOD_MS - now;
    if (window > lastUsed && remaining >= MIN_REMAINING_MS) {
      writeLastWindow(window);
      return totpFor(secret, now);
    }
    await new Promise((r) => setTimeout(r, remaining + 250));
  }
}

export async function signInStaff(page: Page, username: string, password: string) {
  await page.goto(`${STAFF_ORIGIN}/login`);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Email and password step only; lands on /mfa. */
export async function signInAdminPassword(page: Page, email: string, password: string) {
  await page.goto(`${ADMIN_ORIGIN}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/mfa$/);
}

export async function enterTotp(page: Page, secret: string) {
  await page.getByLabel("Authentication code").fill(await freshTotp(secret));
  await page.getByRole("button", { name: "Verify" }).click();
}

/** Full admin sign-in for the seeded admin: password, then TOTP; ends on the Overview. */
export async function signInAdmin(page: Page) {
  await signInAdminPassword(page, SEED_ADMIN.email, SEED_ADMIN.password);
  await enterTotp(page, SEED_ADMIN.totpSecret);
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible({
    timeout: 20_000,
  });
}

// ---- Phase 2 employee fixtures -------------------------------------------------------

export const E2E_EMPLOYEE_PASSWORD = "E2eEmployee-Password-1!";

/**
 * Creates an employee through the same service the admin form uses and returns the
 * generated username. The account is left `invited`; `activateEmployee` makes it active.
 * Employee codes start with `ZE-` so `cleanUpByCodePrefix` can find leftovers.
 */
export async function createEmployee(
  tag: string,
  suffix: string,
  fullName: string,
): Promise<{ id: string; username: string }> {
  const db = serviceClient();
  const { data: admin, error } = await db.from("app_users").select("id").eq("role", "admin").limit(1).single();
  if (error) throw error;
  const { data: dept, error: e2 } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  if (e2) throw e2;
  const res = await createEmployeeRecord(
    db,
    {
      fullName,
      email: `zze2e.${suffix}.${tag}@kidneymate.test`,
      employeeCode: `ZE-${suffix}-${tag}`.slice(0, 20).toUpperCase(),
      jobTitle: "Test Role",
      departmentId: dept.id,
      startDate: "2026-12-01",
    },
    admin.id,
  );
  if (!res.ok) throw new Error(`Could not create the employee: ${res.error}`);
  const { data, error: e3 } = await db.from("app_users").select("username").eq("id", res.employeeId).single();
  if (e3) throw e3;
  return { id: res.employeeId, username: data.username };
}

/** Makes a created employee an active account with a known password. */
export async function activateEmployee(id: string): Promise<void> {
  const db = serviceClient();
  const { error } = await db.auth.admin.updateUserById(id, { ban_duration: "none", password: E2E_EMPLOYEE_PASSWORD });
  if (error) throw error;
  const { error: e2 } = await db.from("app_users").update({ status: "active" }).eq("id", id);
  if (e2) throw e2;
}

/** Removes the employees and everything they own: offers, documents, storage objects, tokens. */
export async function cleanUpEmployees(ids: Iterable<string>): Promise<void> {
  await deleteEmployees(serviceClient(), [...ids]);
}

/** Removes leftovers of an earlier failed run: employees whose code starts with the prefix. */
export async function cleanUpByCodePrefix(prefix: string): Promise<void> {
  const { data } = await serviceClient().from("employees").select("id").like("employee_code", `${prefix}%`);
  await cleanUpEmployees((data ?? []).map((e) => e.id));
}

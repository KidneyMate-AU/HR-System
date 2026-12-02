import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { issueToken } from "@/lib/tokens/tokens";
import {
  ADMIN_ORIGIN,
  resetRateLimits,
  SEED_EMPLOYEE_PASSWORD,
  serviceClient,
  signInStaff,
  STAFF_ORIGIN,
} from "./helpers";

const INVALID_LINK = "This link is invalid or has expired. Ask your administrator for a new one.";
const NEW_PASSWORD = "correct horse battery staple";

// Never send real email from tests; the links are issued directly below.
delete process.env.RESEND_API_KEY;
delete process.env.RESEND_FROM;

const db = serviceClient();
const tag = randomUUID().slice(0, 8);
const created = new Set<string>();
let adminId: string;
let departmentId: string;
let johnId: string;

type Invited = { id: string; username: string };

async function createInvited(suffix: string): Promise<Invited> {
  // Letters only, so the generated username is predictable and unique per run.
  const letters = tag.replace(/[^a-f]/g, "").padEnd(4, "x");
  const res = await createEmployeeRecord(
    db,
    {
      fullName: `Activate ${letters}${suffix}`,
      email: `zze2e.act.${tag}.${suffix}@kidneymate.test`,
      employeeCode: `ZE-${tag}-${suffix}`.slice(0, 20).toUpperCase(),
      jobTitle: "Test Role",
      departmentId,
      startDate: "2026-12-01",
    },
    adminId,
  );
  if (!res.ok) throw new Error(`Could not create the employee: ${res.error}`);
  created.add(res.employeeId);
  const { data, error } = await db.from("app_users").select("username").eq("id", res.employeeId).single();
  if (error) throw error;
  return { id: res.employeeId, username: data.username };
}

async function activationLink(userId: string): Promise<string> {
  const { token } = await issueToken(userId, "activation", adminId);
  return `${STAFF_ORIGIN}/activate?token=${encodeURIComponent(token)}`;
}

async function typeActivation(page: Page, username: string, password = NEW_PASSWORD) {
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("New password").fill(password);
  await page.getByLabel("Confirm password").fill(password);
}

async function fillActivation(page: Page, username: string, password = NEW_PASSWORD) {
  await typeActivation(page, username, password);
  await page.getByRole("button", { name: "Activate account" }).click();
}

async function expectInvalidLinkCard(page: Page) {
  await expect(page.getByText(INVALID_LINK)).toBeVisible();
  await expect(page.getByLabel("New password")).toHaveCount(0);
}

async function restoreJohn() {
  const { error } = await db.auth.admin.updateUserById(johnId, { password: SEED_EMPLOYEE_PASSWORD });
  if (error) throw new Error(`Could not restore JohnSmith's password: ${error.message}`);
}

test.beforeAll(async () => {
  const { data: admin, error } = await db.from("app_users").select("id").eq("role", "admin").limit(1).single();
  if (error) throw error;
  adminId = admin.id;
  const { data: dept, error: e2 } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  if (e2) throw e2;
  departmentId = dept.id;
  const { data: john, error: e3 } = await db.from("app_users").select("id").eq("username", "JohnSmith").single();
  if (e3) throw e3;
  johnId = john.id;
});

test.beforeEach(async () => {
  await resetRateLimits();
});

test.afterAll(async () => {
  await restoreJohn();
  await db.from("auth_tokens").delete().eq("user_id", johnId).eq("kind", "password_reset");
  for (const id of created) {
    await db.from("auth_tokens").delete().eq("user_id", id);
    await db.from("employees").delete().eq("id", id);
    await db.from("app_users").delete().eq("id", id);
    await db.auth.admin.deleteUser(id);
  }
});

test("an activation link sets the password and lands on onboarding, once", async ({ page }) => {
  const employee = await createInvited("a");
  const link = await activationLink(employee.id);

  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: "Activate your account" })).toBeVisible();
  await expect(page.getByText("Confirm your username and choose a password.")).toBeVisible();
  await fillActivation(page, employee.username.toLowerCase());
  await expect(page).toHaveURL(/\/onboarding$/, { timeout: 20_000 });

  const { data } = await db.from("app_users").select("status").eq("id", employee.id).single();
  expect(data?.status).toBe("onboarding");

  // The same link again: refused on open, with no form.
  await page.goto(link);
  await expectInvalidLinkCard(page);
});

test("a tampered activation link is refused", async ({ page }) => {
  const employee = await createInvited("b");
  const link = await activationLink(employee.id);
  const tampered = `${link.slice(0, -1)}${link.endsWith("A") ? "B" : "A"}`;

  await page.goto(tampered);
  await expectInvalidLinkCard(page);

  // A token edited in the open form is refused on submit too. Edit it last: React
  // restores the controlled hidden field whenever the form re-renders.
  await page.goto(link);
  await typeActivation(page, employee.username);
  await page.locator('input[name="token"]').evaluate((input: HTMLInputElement, value) => {
    input.value = value;
  }, new URL(tampered).searchParams.get("token") ?? "");
  await page.getByRole("button", { name: "Activate account" }).click();
  await expect(page.getByText(INVALID_LINK)).toBeVisible();
  await expect(page).toHaveURL(/\/activate\?token=/);
  const { data } = await db.from("app_users").select("status").eq("id", employee.id).single();
  expect(data?.status).toBe("invited");
});

test("the wrong username is refused and the link still works afterwards", async ({ page }) => {
  const employee = await createInvited("c");
  const link = await activationLink(employee.id);

  await page.goto(link);
  await fillActivation(page, "SomebodyElse");
  await expect(page.getByText("That username doesn't match this invitation.").first()).toBeVisible();
  await expect(page).toHaveURL(/\/activate\?token=/);

  await fillActivation(page, employee.username);
  await expect(page).toHaveURL(/\/onboarding$/, { timeout: 20_000 });
});

test("the account link pages don't exist on the admin portal", async ({ page }) => {
  for (const path of ["/activate", "/reset-password"]) {
    const response = await page.goto(`${ADMIN_ORIGIN}${path}?token=anything`);
    expect(response?.status()).toBe(404);
  }
});

test("an admin-issued reset link sets a new password and signs out other devices", async ({ browser }) => {
  const earlier = await browser.newContext();
  const fresh = await browser.newContext();
  try {
    const old = await earlier.newPage();
    await signInStaff(old, "JohnSmith", SEED_EMPLOYEE_PASSWORD);
    await expect(old.getByRole("heading", { level: 1 })).toContainText("John");

    const { token } = await issueToken(johnId, "password_reset", adminId);
    const page = await fresh.newPage();
    await page.goto(`${STAFF_ORIGIN}/reset-password?token=${encodeURIComponent(token)}`);
    await expect(page.getByRole("heading", { level: 1, name: "Choose a new password" })).toBeVisible();
    await expect(page.getByLabel("Username")).toHaveCount(0);
    await page.getByLabel("New password").fill(NEW_PASSWORD);
    await page.getByLabel("Confirm password").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Save password" }).click();

    await expect(page).toHaveURL(`${STAFF_ORIGIN}/`, { timeout: 20_000 });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("John");

    await old.reload();
    await expect(old).toHaveURL(/\/login$/);

    // Single use.
    await page.goto(`${STAFF_ORIGIN}/reset-password?token=${encodeURIComponent(token)}`);
    await expectInvalidLinkCard(page);
  } finally {
    await restoreJohn();
    await earlier.close();
    await fresh.close();
  }
});

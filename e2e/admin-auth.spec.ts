import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createAdminAccount } from "../lib/admin/bootstrap";
import {
  ADMIN_ORIGIN,
  resetRateLimits,
  SEED_ADMIN,
  serviceClient,
  signInAdmin,
  signInAdminPassword,
} from "./helpers";

const IDLE_COOKIE = "km_admin_seen";
const TIMEOUT_NOTICE = "You were signed out after 12 hours of inactivity.";
const FACTORLESS = {
  email: "e2e-factorless-admin@kidneymate.test",
  fullName: "Factorless Tester",
  password: "E2E-Factorless-Pass-99!",
};

const SEED_ORG_NAME = "KidneyMate";

/** Pages through every auth user, so a large local user table can't hide the account. */
async function findAuthUserIdByEmail(email: string): Promise<string | null> {
  const client = serviceClient();
  const perPage = 200;
  for (let page = 1; ; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`Could not list auth users: ${error.message}`);
    const match = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (match) return match.id;
    if (data.users.length < perPage) return null;
  }
}

/** app_users references auth.users with ON DELETE RESTRICT: remove the profile row first. */
async function deleteAdminById(userId: string): Promise<void> {
  const client = serviceClient();
  const { error: rowError } = await client.from("app_users").delete().eq("id", userId);
  if (rowError) throw new Error(`Could not delete the app_users row: ${rowError.message}`);
  const { error: authError } = await client.auth.admin.deleteUser(userId);
  if (authError) throw new Error(`Could not delete the auth user: ${authError.message}`);
}

async function deleteUserByEmail(email: string): Promise<void> {
  const userId = await findAuthUserIdByEmail(email);
  if (userId) await deleteAdminById(userId);
}

async function deleteFinanceDepartments(): Promise<void> {
  const { error } = await serviceClient().from("departments").delete().ilike("name", "finance");
  if (error) throw new Error(`Could not delete Finance departments: ${error.message}`);
}

test.beforeEach(async () => {
  await resetRateLimits();
});

test.describe("admin sign-in and MFA", () => {
  let factorlessId: string | null = null;

  test.beforeAll(async () => {
    // A previous run that died mid-way may have left the account behind.
    await deleteUserByEmail(FACTORLESS.email);
    factorlessId = (await createAdminAccount(serviceClient(), FACTORLESS)).userId;
  });

  test.afterAll(async () => {
    if (factorlessId) await deleteAdminById(factorlessId);
    factorlessId = null;
  });

  test("password sign-in lands on /mfa and /settings is gated until the code is entered", async ({
    page,
  }) => {
    await signInAdminPassword(page, SEED_ADMIN.email, SEED_ADMIN.password);
    await expect(page.getByLabel("Authentication code")).toBeVisible();

    await page.goto(`${ADMIN_ORIGIN}/settings`);
    await expect(page).toHaveURL(/\/mfa$/);
  });

  test("an admin without a factor sees the QR code and setup key", async ({ page }) => {
    await signInAdminPassword(page, FACTORLESS.email, FACTORLESS.password);
    await expect(page.getByRole("heading", { name: "Set up two-step verification" })).toBeVisible();
    await expect(
      page.getByRole("img", { name: "QR code for adding this account to an authenticator app" }),
    ).toBeVisible();
    await expect(page.getByText("Setup key", { exact: true })).toBeVisible();
  });

  test("a fully signed-in admin with a 13 hour old activity cookie is timed out", async ({
    page,
    context,
  }) => {
    // Password, then TOTP, then the Overview: an aal2 session, as a real admin would have.
    await signInAdmin(page);
    await context.addCookies([
      {
        name: IDLE_COOKIE,
        value: String(Date.now() - 13 * 60 * 60 * 1000),
        url: ADMIN_ORIGIN,
      },
    ]);
    const response = await page.goto(`${ADMIN_ORIGIN}/`);
    await expect(page).toHaveURL(/\/login\?reason=timeout$/);
    await expect(page.getByText(TIMEOUT_NOTICE)).toBeVisible();

    // The proxy's redirect clears the auth cookies, so it carries @supabase/ssr's no-store headers.
    const redirect = await response?.request().redirectedFrom()?.response();
    expect(redirect?.status()).toBe(307);
    expect(redirect?.headers()["cache-control"]).toContain("no-store");
    expect(redirect?.headers()["pragma"]).toBe("no-cache");
  });

  test("a missing activity cookie on a password-only admin session also times out", async ({
    page,
    context,
  }) => {
    await signInAdminPassword(page, SEED_ADMIN.email, SEED_ADMIN.password);
    await context.clearCookies({ name: IDLE_COOKIE });
    await page.goto(`${ADMIN_ORIGIN}/`);
    await expect(page).toHaveURL(/\/login\?reason=timeout$/);
    await expect(page.getByText(TIMEOUT_NOTICE)).toBeVisible();
  });
});

test.describe("signed-in admin", () => {
  test.describe.configure({ mode: "serial" });

  let context: BrowserContext;
  let page: Page;
  const orgName = `E2E Org ${Date.now()}`;

  test.beforeAll(async ({ browser }, testInfo) => {
    await resetRateLimits();
    // Leftovers from an interrupted run would make "Finance" a duplicate.
    await deleteFinanceDepartments();

    context = await browser.newContext(testInfo.project.use);
    page = await context.newPage();
  });

  test.afterAll(async () => {
    // Restore the seed value rather than whatever an earlier failed run may have left.
    const { error } = await serviceClient()
      .from("org_settings")
      .update({ org_name: SEED_ORG_NAME })
      .eq("id", true);
    await deleteFinanceDepartments();
    await context.close();
    if (error) throw new Error(`Could not restore the organisation name: ${error.message}`);
  });

  test("full flow: password, MFA code, Overview, and the session survives a reload", async () => {
    await signInAdmin(page);
    await expect(page).toHaveURL(`${ADMIN_ORIGIN}/`);

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
    await expect(page).toHaveURL(`${ADMIN_ORIGIN}/`);
  });

  test("the organisation name change persists across a reload", async () => {
    await page.goto(`${ADMIN_ORIGIN}/settings`);
    const field = page.getByLabel("Organisation name");
    await field.fill(orgName);
    await page.getByRole("button", { name: /save/i }).click();
    await expect(page.getByText("Organisation details saved")).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("Organisation name")).toHaveValue(orgName);
  });

  test("a department can be added and a case-variant duplicate is refused", async () => {
    await page.goto(`${ADMIN_ORIGIN}/settings?tab=departments`);
    const input = page.getByLabel("New department name");
    await input.fill("Finance");
    await page.getByRole("button", { name: "Add department" }).click();
    await expect(page.getByText("Department added")).toBeVisible();
    await expect(page.getByRole("cell", { name: "Finance", exact: true })).toBeVisible();

    await input.fill("finance");
    await page.getByRole("button", { name: "Add department" }).click();
    await expect(page.getByText("A department with that name already exists.")).toBeVisible();
  });
});

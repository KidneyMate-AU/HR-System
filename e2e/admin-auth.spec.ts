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

async function deleteUserByEmail(email: string) {
  const client = serviceClient();
  const { data } = await client.auth.admin.listUsers({ perPage: 200 });
  for (const user of data?.users ?? []) {
    if (user.email === email) {
      await client.from("app_users").delete().eq("id", user.id);
      await client.auth.admin.deleteUser(user.id);
    }
  }
}

test.beforeEach(async () => {
  await resetRateLimits();
});

test.describe("admin sign-in and MFA", () => {
  test.beforeAll(async () => {
    await deleteUserByEmail(FACTORLESS.email);
    await createAdminAccount(serviceClient(), FACTORLESS);
  });

  test.afterAll(async () => {
    // app_users row first, then the auth user.
    await deleteUserByEmail(FACTORLESS.email);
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

  test("a 13 hour old activity cookie sends the admin to the timeout notice", async ({
    page,
    context,
  }) => {
    await signInAdminPassword(page, SEED_ADMIN.email, SEED_ADMIN.password);
    await context.addCookies([
      {
        name: IDLE_COOKIE,
        value: String(Date.now() - 13 * 60 * 60 * 1000),
        url: ADMIN_ORIGIN,
      },
    ]);
    await page.goto(`${ADMIN_ORIGIN}/`);
    await expect(page).toHaveURL(/\/login\?reason=timeout$/);
    await expect(page.getByText(TIMEOUT_NOTICE)).toBeVisible();
  });

  test("a missing activity cookie on a signed-in admin also times out", async ({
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
  let originalOrgName = "";
  const orgName = `E2E Org ${Date.now()}`;

  test.beforeAll(async ({ browser }, testInfo) => {
    await resetRateLimits();
    const client = serviceClient();
    const { data } = await client.from("org_settings").select("org_name").single();
    originalOrgName = data?.org_name ?? "KidneyMate";
    await client.from("departments").delete().ilike("name", "finance");

    context = await browser.newContext(testInfo.project.use);
    page = await context.newPage();
  });

  test.afterAll(async () => {
    const client = serviceClient();
    await client.from("org_settings").update({ org_name: originalOrgName }).eq("id", true);
    await client.from("departments").delete().ilike("name", "finance");
    await context.close();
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

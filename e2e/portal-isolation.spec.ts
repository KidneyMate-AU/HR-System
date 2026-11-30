import { expect, test } from "@playwright/test";
import {
  ADMIN_ORIGIN,
  resetRateLimits,
  SEED_ADMIN,
  SEED_EMPLOYEE_EMAIL,
  SEED_EMPLOYEE_PASSWORD,
  signInStaff,
  STAFF_ORIGIN,
} from "./helpers";

test.beforeEach(async () => {
  await resetRateLimits();
});

test("admin paths on the staff host answer 404", async ({ page }) => {
  const response = await page.goto(`${STAFF_ORIGIN}/admin/settings`);
  expect(response?.status()).toBe(404);
});

test("staff paths on the admin host answer 404", async ({ page }) => {
  const response = await page.goto(`${ADMIN_ORIGIN}/staff`);
  expect(response?.status()).toBe(404);
});

test("a staff session does not carry over to the admin host", async ({ page }) => {
  await signInStaff(page, "JohnSmith", SEED_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("John");

  await page.goto(`${ADMIN_ORIGIN}/`);
  await expect(page).toHaveURL(/admin\.localhost:3000\/login/);
  await expect(page.getByRole("heading", { name: "Admin sign in" })).toBeVisible();
});

test("an employee's credentials are refused on the admin login", async ({ page }) => {
  await page.goto(`${ADMIN_ORIGIN}/login`);
  await page.getByLabel("Email").fill(SEED_EMPLOYEE_EMAIL);
  await page.getByLabel("Password").fill(SEED_EMPLOYEE_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Incorrect email or password.")).toBeVisible();
});

test("the admin's email is refused as a username on the staff login", async ({ page }) => {
  await signInStaff(page, SEED_ADMIN.email, SEED_ADMIN.password);
  await expect(page.getByText("Incorrect username or password.")).toBeVisible();
});

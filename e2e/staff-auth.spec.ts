import { expect, test } from "@playwright/test";
import { resetRateLimits, SEED_EMPLOYEE_PASSWORD, signInStaff, STAFF_ORIGIN } from "./helpers";

test.beforeEach(async () => {
  await resetRateLimits();
});

test("staff sign-in is case-insensitive and lands on Home", async ({ page }) => {
  await signInStaff(page, "johnsmith", SEED_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("John");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /Good (morning|afternoon|evening)/,
  );
});

test("a username with surrounding spaces still signs in", async ({ page }) => {
  await signInStaff(page, "  JohnSmith  ", SEED_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("John");
});

test("the session persists in a new page and the cookie is long-lived and host-only", async ({
  page,
  context,
}) => {
  await signInStaff(page, "JohnSmith", SEED_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("John");

  const second = await context.newPage();
  await second.goto(`${STAFF_ORIGIN}/profile`);
  await expect(second).toHaveURL(/\/profile$/);
  await expect(second.getByRole("heading", { level: 1 })).toBeVisible();

  const cookies = await context.cookies(STAFF_ORIGIN);
  const auth = cookies.filter((c) => /^sb-.*auth-token/.test(c.name));
  expect(auth.length).toBeGreaterThan(0);
  const thirtyDaysMinusOne = Date.now() / 1000 + 29 * 24 * 60 * 60;
  for (const cookie of auth) {
    expect(cookie.expires).toBeGreaterThanOrEqual(thirtyDaysMinusOne);
    expect(cookie.domain.startsWith(".")).toBe(false);
  }
});

test("a wrong password shows the generic error", async ({ page }) => {
  await signInStaff(page, "JohnSmith", "definitely-not-the-password");
  await expect(page.getByText("Incorrect username or password.")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("a suspended account gets the same generic error", async ({ page }) => {
  await signInStaff(page, "JaneDoe", SEED_EMPLOYEE_PASSWORD);
  await expect(page.getByText("Incorrect username or password.")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("six wrong attempts for one username are throttled", async ({ page }) => {
  for (let attempt = 1; attempt <= 5; attempt++) {
    await signInStaff(page, "JohnSmith", `wrong-password-${attempt}`);
    await expect(page.getByText("Incorrect username or password.")).toBeVisible();
  }
  await signInStaff(page, "JohnSmith", "wrong-password-6");
  await expect(page.getByText(/Too many attempts/)).toBeVisible();
});

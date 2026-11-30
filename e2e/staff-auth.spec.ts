import { expect, test } from "@playwright/test";
import {
  resetRateLimits,
  SEED_EMPLOYEE_PASSWORD,
  serviceClient,
  signInStaff,
  STAFF_ORIGIN,
} from "./helpers";

const FORBIDDEN_NOTICE = "This account can't sign in here.";

async function setJohnStatus(status: "active" | "suspended"): Promise<void> {
  const { error } = await serviceClient()
    .from("app_users")
    .update({ status })
    .eq("username", "JohnSmith");
  if (error) throw new Error(`Could not set JohnSmith to ${status}: ${error.message}`);
}

test.beforeEach(async () => {
  await resetRateLimits();
});

// The suspension test restores John itself; this also covers a run killed mid-test.
test.afterAll(async () => {
  await setJohnStatus("active");
});

test("staff sign-in is case-insensitive and lands on Home", async ({ page }) => {
  await signInStaff(page, "johnsmith", SEED_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("John");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /Good (morning|afternoon|evening)/,
  );
  // The clock names its zone (John's display zone in the seed is Asia/Dhaka).
  await expect(page.getByRole("main").getByText("Dhaka", { exact: true })).toBeVisible();
});

test("Sign out from Profile lands on /login and the session is gone", async ({ page }) => {
  await signInStaff(page, "JohnSmith", SEED_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("John");

  await page.goto(`${STAFF_ORIGIN}/profile`);
  await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto(`${STAFF_ORIGIN}/`);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
});

test("an account suspended mid-session is signed out on the next request", async ({ page }) => {
  try {
    await signInStaff(page, "JohnSmith", SEED_EMPLOYEE_PASSWORD);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("John");

    await setJohnStatus("suspended");
    await page.reload();
    await expect(page).toHaveURL(/\/login\?reason=forbidden$/);
    await expect(page.getByText(FORBIDDEN_NOTICE)).toBeVisible();
  } finally {
    await setJohnStatus("active");
  }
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

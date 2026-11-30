import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  activateEmployee,
  ADMIN_ORIGIN,
  cleanUpByCodePrefix,
  cleanUpEmployees,
  createEmployee,
  E2E_EMPLOYEE_PASSWORD,
  resetRateLimits,
  signInAdmin,
  signInStaff,
  STAFF_ORIGIN,
} from "./helpers";

// Never send real email from tests; links come from the copy-link notice.
delete process.env.RESEND_API_KEY;
delete process.env.RESEND_FROM;

const tag = randomUUID().slice(0, 8);
const created = new Set<string>();
const NOT_EMAILED = "Email isn't configured — copy this link and send it privately.";

// One admin sign-in per project: each costs a TOTP window.
test.describe.configure({ mode: "serial" });

let adminPage: Page;
let personId: string;

test.beforeAll(async ({ browser }) => {
  await cleanUpByCodePrefix("ZE-P2");
  const context = await browser.newContext(test.info().project.use);
  adminPage = await context.newPage();
  await signInAdmin(adminPage);
});

test.beforeEach(async () => {
  await resetRateLimits();
});

test.afterAll(async () => {
  await adminPage?.context().close();
  await cleanUpEmployees(created);
});

async function openAccountTab(id: string) {
  await adminPage.goto(`${ADMIN_ORIGIN}/employees/${id}?tab=account`);
  await expect(adminPage.getByRole("heading", { level: 2, name: "Account status" })).toBeVisible();
}

test("an admin creates an employee, who shows as Invited with an activation link", async () => {
  await adminPage.goto(`${ADMIN_ORIGIN}/employees/new`);
  await adminPage.getByLabel("Full name").fill("E2E Person");
  await adminPage.getByLabel("Email").fill(`zze2e.person.${tag}@kidneymate.test`);
  await adminPage.getByLabel("Employee ID").fill(`ZE-P2A-${tag}`.toUpperCase());
  await adminPage.getByLabel("Job title").fill("Test Role");
  await adminPage.getByLabel("Start date").fill("2026-12-01");
  await adminPage.getByRole("combobox", { name: "Department" }).click();
  await adminPage.getByRole("option").first().click();
  await adminPage.getByRole("button", { name: "Create employee" }).click();

  await expect(adminPage.getByText(NOT_EMAILED)).toBeVisible({ timeout: 20_000 });
  await expect(adminPage.getByLabel("One-time link")).toHaveValue(/\/activate\?token=/);

  await adminPage.getByRole("link", { name: "Open profile" }).click();
  await expect(adminPage.getByRole("heading", { level: 1, name: "E2E Person" })).toBeVisible();
  personId = new URL(adminPage.url()).pathname.split("/").pop()!;
  created.add(personId);
  await expect(adminPage.locator('[data-status="invited"]')).toHaveText("Invited");

  // The profile can issue a fresh link, shown in the same notice.
  await adminPage.getByRole("tab", { name: "Account" }).click();
  await adminPage.getByRole("button", { name: "Resend activation link" }).click();
  await expect(adminPage.getByText(NOT_EMAILED)).toBeVisible();
  await expect(adminPage.getByLabel("One-time link")).toHaveValue(/\/activate\?token=/);
});

test("the directory search finds the employee", async () => {
  await adminPage.goto(`${ADMIN_ORIGIN}/employees`);
  await adminPage.getByLabel("Search employees").fill("e2e person");
  await expect(adminPage).toHaveURL(/q=e2e\+person|q=e2e%20person/);
  await expect(adminPage.getByRole("link", { name: "E2E Person" })).toBeVisible();
});

test("suspending an employee signs them out; restoring lets them back in", async ({ page }) => {
  const suspect = await createEmployee(tag, "P2S", "E2E Suspect");
  created.add(suspect.id);
  await activateEmployee(suspect.id);

  // The staff session lives in its own context (the `page` fixture).
  await signInStaff(page, suspect.username, E2E_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");

  await openAccountTab(suspect.id);
  await adminPage.getByRole("button", { name: "Suspend" }).click();
  await adminPage.getByRole("alertdialog").getByRole("button", { name: "Suspend" }).click();
  await expect(adminPage.locator('[data-status="suspended"]').first()).toBeVisible();

  await page.goto(`${STAFF_ORIGIN}/`);
  await expect(page).toHaveURL(/\/login/);
  await signInStaff(page, suspect.username, E2E_EMPLOYEE_PASSWORD);
  await expect(page.getByText("Incorrect username or password.")).toBeVisible();

  await adminPage.getByRole("button", { name: /^Restore/ }).click();
  await expect(adminPage.locator('[data-status="active"]').first()).toBeVisible();
  await signInStaff(page, suspect.username, E2E_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");
});

test("archiving removes the row from the default list and shows it under Archived", async () => {
  await openAccountTab(personId);
  await adminPage.getByRole("button", { name: "Archive" }).click();
  await adminPage.getByRole("alertdialog").getByRole("button", { name: "Archive" }).click();
  await expect(adminPage.locator('[data-status="archived"]').first()).toBeVisible();

  await adminPage.goto(`${ADMIN_ORIGIN}/employees?q=e2e+person`);
  await expect(adminPage.getByLabel("Search employees")).toHaveValue("e2e person");
  await expect(adminPage.getByRole("link", { name: "E2E Person" })).toHaveCount(0);

  await adminPage.getByRole("combobox", { name: "Status" }).click();
  await adminPage.getByRole("option", { name: "Archived" }).click();
  await expect(adminPage).toHaveURL(/status=archived/);
  await expect(adminPage.getByRole("link", { name: "E2E Person" })).toBeVisible();
});

import { randomUUID } from "node:crypto";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  ADMIN_ORIGIN,
  cleanUpByCodePrefix,
  cleanUpEmployees,
  resetRateLimits,
  serviceClient,
  signInAdmin,
  STAFF_ORIGIN,
} from "./helpers";

// Never send real email from tests; links come from the copy-link notice.
delete process.env.RESEND_API_KEY;
delete process.env.RESEND_FROM;

const FIXTURES = path.resolve(import.meta.dirname, "fixtures");
const RESUME = path.join(FIXTURES, "resume.pdf");
const NOT_ALLOWED = path.join(FIXTURES, "not-allowed.exe");
const TYPE_ERROR = "That file type isn't allowed. Upload a PDF, Word document, PNG or JPEG.";
const SUBMITTED_BANNER = "Your onboarding details have been submitted and are awaiting review.";
const NEW_PASSWORD = "correct horse battery staple";

const tag = randomUUID().slice(0, 8);
const created = new Set<string>();

// One admin sign-in per project: each costs a TOTP window.
test.describe.configure({ mode: "serial" });

let adminPage: Page;
let employeeId: string;
let username: string;
let activationLink: string;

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

async function fillPersonalDetails(page: Page) {
  await page.getByLabel("Phone").fill("+61 400 000 000");
  await page.getByLabel("Date of birth").fill("1990-05-17");
  await page.getByLabel("Address line 1").fill("1 Test Street");
  await page.getByLabel("City or suburb").fill("Sydney");
  await page.getByLabel("Country").selectOption("AU");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Documents", exact: true })).toBeVisible();
}

async function submitFromDocuments(page: Page) {
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Review & submit" })).toBeVisible();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByText(SUBMITTED_BANNER)).toBeVisible({ timeout: 20_000 });
}

test("an admin creates an employee, who activates from the copied link", async ({ page }) => {
  await adminPage.goto(`${ADMIN_ORIGIN}/employees/new`);
  await adminPage.getByLabel("Full name").fill("E2E Onboard");
  await adminPage.getByLabel("Email").fill(`zze2e.onboard.${tag}@kidneymate.test`);
  await adminPage.getByLabel("Employee ID").fill(`ZE-P2B-${tag}`.toUpperCase());
  await adminPage.getByLabel("Job title").fill("Test Role");
  await adminPage.getByLabel("Start date").fill("2026-12-01");
  await adminPage.getByRole("combobox", { name: "Department" }).click();
  await adminPage.getByRole("option").first().click();
  await adminPage.getByRole("button", { name: "Create person" }).click();

  const linkInput = adminPage.getByLabel("One-time link");
  await expect(linkInput).toHaveValue(/\/activate\?token=/, { timeout: 20_000 });
  activationLink = await linkInput.inputValue();
  await adminPage.getByRole("link", { name: "Open profile" }).click();
  await expect(adminPage.getByRole("heading", { level: 1, name: "E2E Onboard" })).toBeVisible();
  employeeId = new URL(adminPage.url()).pathname.split("/").pop()!;
  created.add(employeeId);
  const { data, error } = await serviceClient().from("app_users").select("username").eq("id", employeeId).single();
  if (error) throw error;
  username = data.username;

  // The copied link is on the staff origin, which is where the employee opens it.
  expect(activationLink.startsWith(STAFF_ORIGIN)).toBe(true);
  await page.goto(activationLink);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("New password").fill(NEW_PASSWORD);
  await page.getByLabel("Confirm password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Activate account" }).click();
  await expect(page).toHaveURL(/\/onboarding$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1, name: /let's get you set up/ })).toBeVisible();
});

test("onboarding needs a resume, refuses a disallowed file, then submits", async ({ page }) => {
  await page.goto(`${STAFF_ORIGIN}/login`);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/onboarding$/, { timeout: 20_000 });

  await fillPersonalDetails(page);

  // Without a resume the stepper won't leave the Documents step.
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  await expect(page.getByText("Upload your resume to continue.")).toBeVisible();

  // A disallowed file type is refused in the dialog.
  await page.getByRole("button", { name: "Upload resume" }).click();
  await page.getByLabel("File").setInputFiles(NOT_ALLOWED);
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText(TYPE_ERROR);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Upload resume" }).click();
  await page.getByLabel("File").setInputFiles(RESUME);
  await page.getByRole("dialog").getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("No resume uploaded yet.")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();

  await submitFromDocuments(page);
});

test("corrections are requested, resubmitted and approved", async ({ page }) => {
  await adminPage.goto(`${ADMIN_ORIGIN}/employees/${employeeId}?tab=onboarding`);
  await expect(adminPage.getByText(/submitted their onboarding on/)).toBeVisible();
  await adminPage.getByRole("button", { name: "Request corrections" }).click();
  await adminPage.getByLabel("Note to the employee").fill("Please check your address line.");
  await adminPage.getByRole("button", { name: "Send request" }).click();
  await expect(adminPage.getByText("was asked to make changes")).toBeVisible();

  await page.goto(`${STAFF_ORIGIN}/login`);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/onboarding$/, { timeout: 20_000 });
  await expect(page.getByText("Your administrator asked for changes")).toBeVisible();
  await expect(page.getByText("Please check your address line.")).toBeVisible();

  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Documents", exact: true })).toBeVisible();
  await submitFromDocuments(page);

  await adminPage.goto(`${ADMIN_ORIGIN}/employees/${employeeId}?tab=onboarding`);
  await expect(adminPage.getByText(/submitted their onboarding on/)).toBeVisible();
  await adminPage.getByRole("button", { name: "Approve onboarding" }).first().click();
  await expect(adminPage.locator('[data-status="active"]').first()).toBeVisible();

  await page.goto(`${STAFF_ORIGIN}/`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");
  await expect(page.getByText(SUBMITTED_BANNER)).toHaveCount(0);
});

test("an issued offer is accepted by the employee and shows Accepted to the admin", async ({ page }) => {
  await adminPage.goto(`${ADMIN_ORIGIN}/employees/${employeeId}?tab=offers`);
  await adminPage.getByRole("button", { name: "New offer" }).click();
  await expect(adminPage.getByRole("heading", { level: 1, name: "Offer letter" })).toBeVisible({ timeout: 20_000 });
  await adminPage.getByRole("button", { name: "Issue offer" }).click();
  await adminPage.getByRole("alertdialog").getByRole("button", { name: "Issue offer" }).click();
  await expect(adminPage.getByLabel("One-time link")).toBeVisible({ timeout: 30_000 });
  await expect(adminPage.locator('[data-status="issued"]').first()).toBeVisible();

  await page.goto(`${STAFF_ORIGIN}/login`);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${STAFF_ORIGIN}/`, { timeout: 20_000 });
  await page.goto(`${STAFF_ORIGIN}/agreements`);
  const section = page.locator("[data-agreement]").first();
  await expect(section.getByText("Offer letter", { exact: false }).first()).toBeVisible();
  await expect(section.locator('[data-status="issued"]')).toBeVisible();
  await section.getByRole("button", { name: /^Accept/ }).click();
  // Accepting means signing: type the name shown, draw a signature, give consent.
  const dialog = page.getByRole("dialog");
  const legalName = (await dialog.getByText("Your full legal name:").locator("strong").textContent())!.trim();
  await dialog.getByLabel("Type your full legal name").fill(legalName);
  const box = (await dialog.getByTestId("signature-canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.3, { steps: 8 });
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, { steps: 8 });
  await page.mouse.up();
  await dialog.getByLabel(/I agree to sign this document electronically/).check();
  await dialog.getByRole("button", { name: "Sign and accept" }).click();
  await expect(section.getByText(/Signed on/)).toBeVisible({ timeout: 30_000 });

  await adminPage.goto(`${ADMIN_ORIGIN}/employees/${employeeId}?tab=offers`);
  await expect(adminPage.locator('[data-status="accepted"]').first()).toHaveText("Accepted");
});

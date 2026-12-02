import { randomUUID } from "node:crypto";
import { devices, expect, test, type Page } from "@playwright/test";
import type { Database } from "@/lib/database.types";
import {
  activateEmployee,
  ADMIN_ORIGIN,
  cleanUpByCodePrefix,
  cleanUpEmployees,
  createEmployee,
  E2E_EMPLOYEE_PASSWORD,
  resetRateLimits,
  serviceClient,
  signInAdmin,
  signInStaff,
  STAFF_ORIGIN,
} from "./helpers";

// Never send real email from tests.
delete process.env.RESEND_API_KEY;
delete process.env.RESEND_FROM;

const tag = randomUUID().slice(0, 8);
const ICA = "Independent contractor agreement";

test.describe.configure({ mode: "serial" });

let adminPage: Page;
let employeeId: string;
let username: string;
let orgBefore: Database["public"]["Tables"]["org_settings"]["Update"] | null = null;

test.beforeAll(async ({ browser }) => {
  await cleanUpByCodePrefix("ZE-P5G");
  await resetRateLimits();
  const db = serviceClient();
  // Contractor agreements need a complete legal entity; put the original values back afterwards.
  const { data: org } = await db.from("org_settings").select("legal_name, company_address, registered_country, signatory_name").eq("id", true).single();
  orgBefore = org;
  await db
    .from("org_settings")
    .update({ legal_name: "KidneyMate E2E Pty Ltd", company_address: "1 Test St, Sydney NSW 2000", registered_country: "AU", signatory_name: "E2E Signatory" })
    .eq("id", true);

  const e = await createEmployee(tag, "P5G", `E2E Agreement ${tag}`);
  employeeId = e.id;
  username = e.username;
  await activateEmployee(employeeId);
  await db.from("employees").update({ engagement_type: "contractor" }).eq("id", employeeId);
  adminPage = await (await browser.newContext(test.info().project.use)).newPage();
  await signInAdmin(adminPage);
});

test.afterAll(async () => {
  await adminPage?.context().close();
  if (orgBefore) await serviceClient().from("org_settings").update(orgBefore).eq("id", true);
  await cleanUpEmployees([employeeId].filter(Boolean));
});

test("an admin issues an independent contractor agreement; the contractor accepts it on mobile and sees the checksum", async ({ browser }) => {
  await adminPage.goto(`${ADMIN_ORIGIN}/employees/${employeeId}?tab=offers`);
  await expect(adminPage.getByLabel("Agreement type")).toHaveValue("independent_contractor_agreement");
  await adminPage.waitForLoadState("networkidle");
  await adminPage.getByRole("button", { name: "New offer" }).click();
  await expect(adminPage.getByRole("heading", { level: 1, name: ICA })).toBeVisible({ timeout: 20_000 });
  await adminPage.getByRole("button", { name: "Issue offer" }).click();
  await adminPage.getByRole("alertdialog").getByRole("button", { name: "Issue offer" }).click();
  await expect(adminPage.getByLabel("One-time link")).toBeVisible({ timeout: 30_000 });

  const mobile = await (await browser.newContext({ ...devices["Pixel 7"], baseURL: STAFF_ORIGIN })).newPage();
  try {
    await signInStaff(mobile, username, E2E_EMPLOYEE_PASSWORD);
    await expect(mobile.getByRole("heading", { level: 1 })).toContainText("E2E");
    await mobile.goto(`${STAFF_ORIGIN}/agreements`);
    const card = mobile.locator("[data-agreement]").first();
    await expect(card.getByText(ICA)).toBeVisible();
    await expect(card.getByRole("button", { name: "Upload signed copy" })).toHaveCount(0);
    await expect(card.locator("code")).toHaveText(/^[0-9a-f]{12}$/);

    await card.getByRole("button", { name: "Accept agreement" }).click();
    const dialog = mobile.getByRole("dialog");
    const signButton = dialog.getByRole("button", { name: "Sign and accept" });
    await expect(signButton).toBeDisabled();
    await dialog.getByLabel("Type your full legal name").fill(`E2E Agreement ${tag}`);
    const canvas = dialog.getByTestId("signature-canvas");
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    await mobile.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.6);
    await mobile.mouse.down();
    await mobile.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.25, { steps: 8 });
    await mobile.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7, { steps: 8 });
    await mobile.mouse.up();
    await dialog.getByLabel(/I agree to sign this document electronically/).check();
    await expect(signButton).toBeEnabled();
    await signButton.click();
    await expect(card.getByText(/Signed on/)).toBeVisible({ timeout: 30_000 });
    await expect(card.getByRole("link", { name: "View signed PDF" })).toBeVisible({ timeout: 30_000 });
    await expect(card.locator("code")).toHaveText(/^[0-9a-f]{12}$/);
  } finally {
    await mobile.context().close();
  }

  await adminPage.goto(`${ADMIN_ORIGIN}/employees/${employeeId}?tab=offers`);
  await expect(adminPage.locator('[data-status="accepted"]').first()).toHaveText("Accepted");
});

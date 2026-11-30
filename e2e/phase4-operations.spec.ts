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
  serviceClient,
  signInAdmin,
  signInStaff,
  STAFF_ORIGIN,
} from "./helpers";

// Email and Google are never configured in tests; links come from the copy-link notice.
delete process.env.RESEND_API_KEY;
delete process.env.RESEND_FROM;
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;

const tag = randomUUID().slice(0, 8);
const NAME = `E2E Ops ${tag}`;
const TASK = `E2E task ${tag}`;
const SUMMARY = `E2E summary ${tag}`;
const NOT_EMAILED = "Email isn't configured — copy this link and send it privately.";
const startedAt = new Date().toISOString();

test.describe.configure({ mode: "serial" });

let adminPage: Page;
let staffPage: Page;
let employeeId: string;
let username: string;
let taskId: string;

test.beforeAll(async ({ browser }) => {
  await cleanUpByCodePrefix("ZE-P4");
  await resetRateLimits();
  const e = await createEmployee(tag, "P4", NAME);
  employeeId = e.id;
  username = e.username;
  await activateEmployee(employeeId);
  const project = test.info().project.use;
  adminPage = await (await browser.newContext(project)).newPage();
  await signInAdmin(adminPage);
  staffPage = await (await browser.newContext(project)).newPage();
  await signInStaff(staffPage, username, E2E_EMPLOYEE_PASSWORD);
  await expect(staffPage.getByRole("heading", { level: 1 })).toContainText("E2E");
});

test.afterAll(async () => {
  const db = serviceClient();
  const { data: reqs } = await db.from("requests").select("id").eq("employee_id", employeeId);
  const reqIds = (reqs ?? []).map((r) => r.id);
  if (reqIds.length) {
    const { data: files } = await db.from("request_attachments").select("storage_path").in("request_id", reqIds);
    if (files?.length) await db.storage.from("request-attachments").remove(files.map((f) => f.storage_path));
    await db.from("requests").delete().in("id", reqIds);
  }
  const { data: tasks } = await db.from("tasks").select("id").eq("assignee_employee_id", employeeId);
  const taskIds = (tasks ?? []).map((t) => t.id);
  if (taskIds.length) {
    const { data: files } = await db.from("task_attachments").select("storage_path").in("task_id", taskIds);
    if (files?.length) await db.storage.from("task-attachments").remove(files.map((f) => f.storage_path));
    await db.from("tasks").delete().in("id", taskIds);
  }
  const { data: wus } = await db.from("work_updates").select("id").eq("employee_id", employeeId);
  const wuIds = (wus ?? []).map((w) => w.id);
  if (wuIds.length) {
    const { data: files } = await db.from("work_update_attachments").select("storage_path").in("work_update_id", wuIds);
    if (files?.length) await db.storage.from("work-update-staging").remove(files.map((f) => f.storage_path));
    await db.from("work_updates").delete().in("id", wuIds);
  }
  // Notifications the admin received from this run.
  const { data: admins } = await db.from("app_users").select("id").eq("role", "admin");
  await db.from("notifications").delete().in("user_id", (admins ?? []).map((a) => a.id)).gte("created_at", startedAt);
  await adminPage?.context().close();
  await staffPage?.context().close();
  await cleanUpEmployees([employeeId]);
});

test.beforeEach(async () => {
  await resetRateLimits();
});

test("a task assignment shows in the bell, which marks it read", async () => {
  await adminPage.goto(`${ADMIN_ORIGIN}/tasks`);
  await adminPage.getByRole("button", { name: "New task" }).click();
  const dialog = adminPage.getByRole("dialog");
  await dialog.getByLabel("Title").fill(TASK);
  await dialog.getByLabel("Assignee").selectOption({ label: NAME });
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(adminPage.getByRole("link", { name: TASK })).toBeVisible({ timeout: 20_000 });
  const href = await adminPage.getByRole("link", { name: TASK }).getAttribute("href");
  taskId = new URL(href!, ADMIN_ORIGIN).searchParams.get("id")!;

  await staffPage.goto(`${STAFF_ORIGIN}/`);
  const bell = staffPage.getByRole("button", { name: /^Notifications, 1 unread$/ });
  await expect(bell).toBeVisible({ timeout: 20_000 });
  await bell.click();
  await expect(staffPage.getByText(`New task: ${TASK}`)).toBeVisible();
  await staffPage.getByRole("button", { name: "Mark all read" }).click();
  await expect(staffPage.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();

  await staffPage.reload();
  await expect(staffPage.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
});

test("a work update submitted twice is one record, with Drive awaiting configuration", async () => {
  await staffPage.goto(`${STAFF_ORIGIN}/work-updates`);
  const summary = staffPage.getByLabel("What did you work on?");
  await summary.fill(SUMMARY);
  await staffPage.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(staffPage.getByText("Update submitted")).toBeVisible();
  await expect(staffPage.getByText("Drive not configured")).toBeVisible();

  await summary.fill(`${SUMMARY} edited`);
  await staffPage.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(staffPage.getByRole("button", { name: "Submit", exact: true })).toBeEnabled();

  const { data } = await serviceClient().from("work_updates").select("status, summary, drive_status").eq("employee_id", employeeId);
  expect(data).toEqual([{ status: "submitted", summary: `${SUMMARY} edited`, drive_status: "not_configured" }]);

  // The admin's Integrations tab says the same.
  await adminPage.goto(`${ADMIN_ORIGIN}/settings?tab=integrations`);
  await expect(adminPage.getByText("Awaiting configuration").first()).toBeVisible();
});

test("a task goes in progress, submitted, then the admin completes it", async () => {
  await staffPage.goto(`${STAFF_ORIGIN}/tasks?id=${taskId}`);
  await staffPage.getByRole("button", { name: "Mark in progress" }).click();
  await expect(staffPage.getByText(/In progress ·/)).toBeVisible();
  await staffPage.getByRole("button", { name: "Submit for review" }).click();
  await expect(staffPage.getByText(/Submitted ·/)).toBeVisible();
  await expect(staffPage.getByRole("button", { name: "Submit for review" })).toBeDisabled();

  await adminPage.goto(`${ADMIN_ORIGIN}/tasks?id=${taskId}`);
  await expect(adminPage.getByText(/Submitted · /).first()).toBeVisible();
  await adminPage.getByRole("button", { name: "Mark completed" }).click();
  await expect(adminPage.getByText(/Completed · /).first()).toBeVisible();

  await staffPage.reload();
  await expect(staffPage.getByText(/Completed · /).first()).toBeVisible();
  const { data } = await serviceClient().from("tasks").select("status").eq("id", taskId).single();
  expect(data!.status).toBe("completed");
});

// A posted message is a <p>; the reply box is a textarea, which must not satisfy the check.
const posted = (page: Page, text: string) => page.locator("p", { hasText: text });

async function newRequest(subject: string, type?: string): Promise<string> {
  await staffPage.goto(`${STAFF_ORIGIN}/requests`);
  const form = staffPage.getByRole("form", { name: "New request" });
  if (type) await form.getByLabel("Type").selectOption({ label: type });
  await form.getByLabel("Subject").fill(subject);
  await form.getByLabel("Details").fill("E2E details");
  await form.getByRole("button", { name: "Send request" }).click();
  await expect(staffPage).toHaveURL(/\/requests\?id=/);
  return new URL(staffPage.url()).searchParams.get("id")!;
}

test("a request thread round trip ends resolved", async () => {
  const id = await newRequest(`E2E general ${tag}`);
  await adminPage.goto(`${ADMIN_ORIGIN}/requests?id=${id}`);
  await adminPage.getByLabel("Message").fill("Admin reply");
  await adminPage.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(posted(adminPage, "Admin reply")).toBeVisible();

  await staffPage.reload();
  await expect(posted(staffPage, "Admin reply")).toBeVisible();
  await staffPage.getByLabel("Message").fill("Employee follow-up");
  await staffPage.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(posted(staffPage, "Employee follow-up")).toBeVisible();

  await adminPage.reload();
  await expect(posted(adminPage, "Employee follow-up")).toBeVisible();
  await adminPage.getByLabel("Message").fill("All sorted");
  await adminPage.getByRole("button", { name: "Resolve" }).click();
  await expect(adminPage.getByText("This request is resolved.")).toBeVisible();

  await staffPage.reload();
  await expect(staffPage.getByText("This request is resolved.")).toBeVisible();
  await expect(posted(staffPage, "All sorted")).toBeVisible();
});

test("approving a password-reset request shows the copy-link box", async () => {
  const id = await newRequest(`E2E reset ${tag}`, "Password reset");
  await adminPage.goto(`${ADMIN_ORIGIN}/requests?id=${id}`);
  await adminPage.getByRole("button", { name: "Approve and send reset link" }).click();
  await expect(adminPage.getByText(NOT_EMAILED)).toBeVisible({ timeout: 20_000 });
  await expect(adminPage.getByLabel("One-time link")).toHaveValue(/\/reset-password\?token=/);
  await adminPage.reload();
  await expect(adminPage.getByText("This request is resolved.")).toBeVisible();
});

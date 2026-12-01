import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { evaluateWorkday } from "@/lib/attendance/evaluate";
import { workDateFor, zonedTimeToUtc } from "@/lib/time/work-date";
import { isSupportedTimeZone, type SupportedTimeZone } from "@/lib/time/zones";
import {
  activateEmployee,
  ADMIN_ORIGIN,
  cleanUpEmployees,
  createEmployee,
  E2E_EMPLOYEE_PASSWORD,
  resetRateLimits,
  serviceClient,
  signInAdmin,
  signInStaff,
  STAFF_ORIGIN,
} from "./helpers";

// Must match the CRON_SECRET the webServer gets in playwright.config.ts.
const CRON_SECRET = "e2e-cron-secret";
const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:55322/postgres";
const PREFIX = "ZE-P3";

const db = serviceClient();
// Hex digits to letters, so the generated usernames stay letters only.
const tag = randomUUID().slice(0, 6).replace(/\d/g, (d) => "ghijklmnop"[Number(d)]!);
const created = new Set<string>();
let adminPage: Page;
let adminTz: SupportedTimeZone;
let reportingTz: SupportedTimeZone;
type Person = { id: string; username: string; name: string };
let avail: Person; // availability submission, exception and cron days
let punchy: Person; // punch flow with an open window around now
let late: Person; // clock-on outside an approved window

async function makePerson(suffix: string, label: string): Promise<Person> {
  const name = `Att${label} ${tag}`;
  const { id, username } = await createEmployee(tag, `P3${suffix}`, name);
  await activateEmployee(id);
  created.add(id);
  return { id, username, name };
}

/** Removes attendance and availability rows (the replica role skips append-only triggers), then the employees. */
async function cleanUp(ids: string[]) {
  if (ids.length) {
    const list = `'{${ids.join(",")}}'::uuid[]`;
    execFileSync("psql", [DB_URL, "-q", "-c", `set session_replication_role = replica;
      delete from public.attendance_corrections where shift_id in (select id from public.shifts where employee_id = any(${list}));
      delete from public.breaks where shift_id in (select id from public.shifts where employee_id = any(${list}));
      delete from public.shifts where employee_id = any(${list});
      delete from public.attendance_days where employee_id = any(${list});
      delete from public.attendance_day_versions where employee_id = any(${list});
      delete from public.attendance_events where employee_id = any(${list});
      delete from public.availability_windows where submission_id in (select id from public.availability_submissions where employee_id = any(${list}));
      delete from public.availability_submissions where employee_id = any(${list});`], { stdio: "pipe" });
  }
  await cleanUpEmployees(ids);
}

async function approvedWindow(employeeId: string, date: string, startsAt: Date, endsAt: Date, tz: SupportedTimeZone) {
  const { data: sub, error } = await db
    .from("availability_submissions")
    .insert({ employee_id: employeeId, period_start: date, period_end: date, entry_tz: tz, status: "approved", reviewed_at: new Date().toISOString() })
    .select("id").single();
  if (error) throw error;
  const w = await db.from("availability_windows").insert({ submission_id: sub.id, work_date: date, starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString() });
  if (w.error) throw w.error;
}

async function seedShift(employeeId: string, date: string, on: string, off: string, tz: SupportedTimeZone) {
  await approvedWindow(employeeId, date, zonedTimeToUtc(date, "09:00", tz), zonedTimeToUtc(date, "17:00", tz), tz);
  const clockOn = zonedTimeToUtc(date, on, tz).toISOString();
  const s = await db.from("shifts").insert({ employee_id: employeeId, work_date: date, clock_on_at: clockOn, clock_off_at: zonedTimeToUtc(date, off, tz).toISOString(), original_clock_on_at: clockOn });
  if (s.error) throw s.error;
  const d = await db.from("attendance_days").upsert({ employee_id: employeeId, work_date: date, needs_evaluation: true });
  if (d.error) throw d.error;
}

const dayRow = async (employeeId: string, date: string) =>
  (await db.from("attendance_days").select("status, needs_evaluation").eq("employee_id", employeeId).eq("work_date", date).single()).data;

async function staffPage(browser: import("@playwright/test").Browser, person: Person): Promise<Page> {
  const page = await (await browser.newContext(test.info().project.use)).newPage();
  await signInStaff(page, person.username, E2E_EMPLOYEE_PASSWORD);
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto(`${STAFF_ORIGIN}/attendance`);
  await expect(page.getByRole("heading", { level: 1, name: "Attendance" })).toBeVisible();
  return page;
}

test.describe.serial("Phase 3 availability and attendance", () => {
  test.beforeAll(async ({ browser }) => {
    await resetRateLimits();
    const stale = await db.from("employees").select("id").like("employee_code", `${PREFIX}%`);
    await cleanUp((stale.data ?? []).map((e) => e.id));
    const { data: org } = await db.from("org_settings").select("reporting_tz").single();
    if (!isSupportedTimeZone(org?.reporting_tz)) throw new Error("no reporting tz");
    reportingTz = org.reporting_tz;
    const { data: admin } = await db.from("app_users").select("display_tz").eq("role", "admin").limit(1).single();
    adminTz = isSupportedTimeZone(admin?.display_tz) ? admin.display_tz : "Asia/Dhaka";
    avail = await makePerson("A", "Avail");
    punchy = await makePerson("B", "Punch");
    late = await makePerson("C", "Late");
    adminPage = await (await browser.newContext(test.info().project.use)).newPage();
    await signInAdmin(adminPage);
  });

  test.beforeEach(async () => {
    await resetRateLimits();
  });

  test.afterAll(async () => {
    await adminPage?.context().close();
    await cleanUp([...created]);
  });

  test("a submitted availability week is approved by the admin", async ({ browser }) => {
    const page = await staffPage(browser, avail);
    const next = new Date(Date.now() + 14 * 86400000);
    next.setUTCDate(next.getUTCDate() - ((next.getUTCDay() + 6) % 7)); // Monday of the week after next
    const monday = next.toISOString().slice(0, 10);
    await page.goto(`${STAFF_ORIGIN}/availability?week=${monday}`);
    await page.locator(`[data-date="${monday}"]`).getByRole("button", { name: "Add window" }).click();
    await page.getByRole("button", { name: "Submit for approval" }).click();
    await expect(page.getByText("Availability submitted for approval")).toBeVisible();
    await page.context().close();

    await adminPage.goto(`${ADMIN_ORIGIN}/approvals?tab=availability`);
    const item = adminPage.getByRole("listitem").filter({ hasText: avail.name });
    await item.getByRole("button", { name: "Approve" }).click();
    await expect(adminPage.getByText("Availability approved")).toBeVisible();
    await expect.poll(async () =>
      (await db.from("availability_submissions").select("status").eq("employee_id", avail.id).eq("period_start", monday).single()).data?.status,
    ).toBe("approved");
  });

  test("a double-clicked Clock On makes one shift; a second device sees it", async ({ browser }) => {
    const now = new Date();
    const date = workDateFor(now, reportingTz);
    await approvedWindow(punchy.id, date, new Date(now.getTime() - 5 * 60000), new Date(now.getTime() + 10 * 60000), reportingTz);

    const page = await staffPage(browser, punchy);
    await page.getByRole("button", { name: "Clock On" }).dblclick();
    await expect(page.getByRole("button", { name: "Start Break" })).toBeVisible();
    expect((await db.from("shifts").select("id").eq("employee_id", punchy.id)).data).toHaveLength(1);
    await expect(page.getByRole("dialog")).toHaveCount(0); // inside the window: no explanation

    const second = await staffPage(browser, punchy);
    await expect(second.getByRole("button", { name: "Start Break" })).toBeVisible();
    await second.getByRole("button", { name: "Start Break" }).click();
    await expect(second.getByRole("button", { name: "End Break" })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("button", { name: "End Break" })).toBeVisible();
    await page.getByRole("button", { name: "End Break" }).click();
    await expect(page.getByRole("button", { name: "Start Break" })).toBeVisible();
    await page.getByRole("button", { name: "Clock Off" }).click();
    await expect(page).toHaveURL(/\/work-updates\?date=\d{4}-\d{2}-\d{2}/);

    const { data: shifts } = await db.from("shifts").select("clock_off_at, breaks(end_at)").eq("employee_id", punchy.id);
    expect(shifts).toHaveLength(1);
    expect(shifts![0]!.clock_off_at).not.toBeNull();
    expect(shifts![0]!.breaks).toHaveLength(1);
    expect(shifts![0]!.breaks[0]!.end_at).not.toBeNull();
    await page.context().close();
    await second.context().close();
  });

  test("a clock-on outside the approved window asks for an explanation", async ({ browser }) => {
    const now = new Date();
    const date = workDateFor(now, reportingTz);
    // A window that has already ended: the clock-on cannot be within tolerance of it.
    const start = zonedTimeToUtc(date, "00:00", reportingTz);
    await approvedWindow(late.id, date, start, new Date(start.getTime() + 60000), reportingTz);

    const page = await staffPage(browser, late);
    await page.getByRole("button", { name: "Clock On" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Explain your clock on")).toBeVisible();
    await dialog.getByLabel("Reason").fill("Train was delayed");
    await dialog.getByRole("button", { name: "Save reason" }).click();
    await expect(page.getByText("Reason saved.")).toBeVisible();
    await expect(dialog).toHaveCount(0);
    const { data } = await db.from("shifts").select("clock_on_explanation, explanation_outstanding").eq("employee_id", late.id).single();
    expect(data).toMatchObject({ clock_on_explanation: "Train was delayed", explanation_outstanding: false });
    await page.context().close();
  });

  test("the admin corrects a late clock-on and approves the day", async () => {
    const date = "2026-11-20";
    await seedShift(avail.id, date, "09:40", "17:00", adminTz);
    await evaluateWorkday(db, avail.id, date);
    expect((await dayRow(avail.id, date))?.status).toBe("pending_review");

    await adminPage.goto(`${ADMIN_ORIGIN}/approvals`);
    const row = adminPage.getByRole("listitem").filter({ hasText: avail.name }).filter({ hasText: date });
    await row.getByRole("button", { name: "Correct a punch" }).click();
    const dialog = adminPage.getByRole("dialog");
    await dialog.getByLabel("Punch").selectOption({ index: 0 });
    await dialog.getByLabel("Time").fill("09:05");
    await dialog.getByLabel("Reason (required)").fill("Door system was down");
    await dialog.getByRole("button", { name: "Save correction" }).click();
    await expect(adminPage.getByText("Correction recorded")).toBeVisible();

    // The corrected day is re-evaluated; the cron does the same in production. On time now, so it auto-approves.
    await evaluateWorkday(db, avail.id, date);
    expect((await dayRow(avail.id, date))?.status).toBe("approved");
    const { data: shifts } = await db.from("shifts").select("id").eq("employee_id", avail.id).eq("work_date", date);
    const { data: fixes } = await db.from("attendance_corrections").select("reason").eq("shift_id", shifts![0]!.id);
    expect(fixes).toEqual([expect.objectContaining({ reason: "Door system was down" })]);
  });

  test("the admin approves a late day from the queue", async () => {
    const date = "2026-11-19";
    await seedShift(avail.id, date, "09:45", "17:00", adminTz);
    await evaluateWorkday(db, avail.id, date);
    await adminPage.goto(`${ADMIN_ORIGIN}/approvals`);
    const row = adminPage.getByRole("listitem").filter({ hasText: avail.name }).filter({ hasText: date });
    await row.getByRole("button", { name: "Approve" }).click();
    await expect(adminPage.getByText("Day approved")).toBeVisible();
    await expect.poll(async () => (await dayRow(avail.id, date))?.status).toBe("approved");
    const { data } = await db.from("attendance_day_versions").select("approval_mode").eq("employee_id", avail.id).eq("work_date", date).not("approved_at", "is", null);
    expect(data?.at(-1)?.approval_mode).toBe("manual");
  });

  test("the evaluation endpoint needs the secret and evaluates a flagged past day", async ({ request }) => {
    const date = "2026-11-18";
    await seedShift(avail.id, date, "09:00", "17:00", adminTz);
    const url = `${STAFF_ORIGIN}/api/cron/tick`;
    expect((await request.post(url)).status()).toBe(401);
    expect((await request.post(url, { headers: { authorization: "Bearer wrong" } })).status()).toBe(401);
    const res = await request.post(url, { headers: { authorization: `Bearer ${CRON_SECRET}` } });
    expect(res.status()).toBe(200);
    expect((await res.json()).attendance.evaluated).toBeGreaterThanOrEqual(1);
    expect(await dayRow(avail.id, date)).toMatchObject({ status: "approved", needs_evaluation: false });
  });
});

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  activateEmployee,
  cleanUpByCodePrefix,
  cleanUpEmployees,
  createEmployee,
  E2E_EMPLOYEE_PASSWORD,
  resetRateLimits,
  serviceClient,
  signInStaff,
  STAFF_ORIGIN,
} from "./helpers";

const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:55322/postgres";
const tag = randomUUID().slice(0, 8);
let employeeId: string;
let username: string;

// Insert-only fee terms and frozen attendance rows are removed with triggers off, as the other fixtures do.
const wipe = (id: string) =>
  execFileSync("psql", [DB_URL, "-q", "-c", `set session_replication_role = replica;
    delete from public.service_fee_terms where employee_id = '${id}';
    delete from public.attendance_days where employee_id = '${id}';
    delete from public.attendance_day_versions where employee_id = '${id}';`], { stdio: "pipe" });

test.beforeAll(async () => {
  const leftovers = await serviceClient().from("employees").select("id").like("employee_code", "ZE-P5%");
  for (const e of leftovers.data ?? []) wipe(e.id);
  await cleanUpByCodePrefix("ZE-P5");
  await resetRateLimits();
  const e = await createEmployee(tag, "P5", `E2E Contractor ${tag}`);
  employeeId = e.id;
  username = e.username;
  await activateEmployee(employeeId);
  const db = serviceClient();
  await db.from("employees").update({ engagement_type: "contractor" }).eq("id", employeeId);
  await db.from("service_fee_terms").insert({
    employee_id: employeeId, effective_from: "2026-01-01", method: "proportional_monthly", monthly_fee: "25000", currency: "BDT",
    monthly_target_hours: "160", target_basis: "fixed", reason: "E2E terms",
  } as never);
  const date = `${new Date().toISOString().slice(0, 7)}-01`;
  await db.from("attendance_days").insert({ employee_id: employeeId, work_date: date, status: "approved", needs_evaluation: false });
  const { data: v } = await db
    .from("attendance_day_versions")
    .insert({ employee_id: employeeId, work_date: date, net_min: 480, break_min: 30, status: "approved" } as never)
    .select("id")
    .single();
  await db.from("attendance_days").update({ current_version_id: v!.id }).eq("employee_id", employeeId).eq("work_date", date);
});

test.afterAll(async () => {
  if (employeeId) {
    wipe(employeeId);
    await cleanUpEmployees([employeeId]);
  }
});

test("a contractor sees approved hours and the estimated fee on Payments", async ({ page }) => {
  await signInStaff(page, username, E2E_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");
  await page.goto(`${STAFF_ORIGIN}/payments`);
  await expect(page.getByRole("heading", { name: "Payments" })).toBeVisible();
  await expect(page.getByTestId("approved-hours")).toHaveText("8.00 h");
  await expect(page.getByTestId("estimated-total")).toHaveText("BDT 1,250.00");
  await expect(page.getByRole("button", { name: /Request payment \(opens/ })).toBeDisabled();
});

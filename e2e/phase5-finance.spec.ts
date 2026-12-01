import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  ADMIN_ORIGIN,
  activateEmployee,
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

const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:55322/postgres";
const tag = randomUUID().slice(0, 8);
let employeeId: string;
let username: string;
let code: string;
let orgBefore: string;
// The month before this one: open for payment requests, with 3 approved 8-hour days (3,750.00).
const now = new Date();
const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);

// Insert-only fee terms and frozen attendance rows are removed with triggers off, as the other fixtures do.
const psql = (sql: string) => execFileSync("psql", [DB_URL, "-v", "ON_ERROR_STOP=1", "-qAt", "-c", sql], { stdio: "pipe" }).toString().trim();
const wipe = (id: string) =>
  execFileSync("psql", [DB_URL, "-q", "-c", `set session_replication_role = replica;
    delete from public.notifications n using public.invoices i where i.employee_id = '${id}' and n.dedupe_key like 'invoice:' || i.id || ':%';
    delete from public.outbound_messages m using public.invoices i where i.employee_id = '${id}' and m.dedupe_key like '%:invoice:' || i.id || ':%';
    delete from public.payments where invoice_id in (select id from public.invoices where employee_id = '${id}');
    delete from public.invoice_events where invoice_id in (select id from public.invoices where employee_id = '${id}');
    delete from public.invoice_adjustments where invoice_id in (select id from public.invoices where employee_id = '${id}');
    delete from public.invoice_lines where invoice_id in (select id from public.invoices where employee_id = '${id}');
    delete from public.invoices where employee_id = '${id}';
    delete from public.invoice_sequences where employee_id = '${id}';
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

  code = (await db.from("employees").select("employee_code").eq("id", employeeId).single()).data!.employee_code;
  orgBefore = psql(`select json_build_object('l', legal_name, 'a', company_address, 'c', registered_country, 's', signatory_name) from public.org_settings`);
  psql(`update public.org_settings set legal_name = coalesce(legal_name, 'KidneyMate Pty Ltd'), company_address = coalesce(company_address, '1 Test St'),
        registered_country = coalesce(registered_country, 'AU'), signatory_name = coalesce(signatory_name, 'Signer')`);
  psql(`do $$ declare d uuid := gen_random_uuid(); dv uuid := gen_random_uuid(); o uuid := gen_random_uuid(); v uuid := gen_random_uuid();
          adm uuid := (select id from public.app_users where role = 'admin' limit 1); vv uuid; i int;
    begin
      insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by) values (d, '${employeeId}', 'contractor_agreement', 'ICA', true, adm);
      insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by) values (dv, d, 1, 'ze/' || d || '/v1.pdf', 'application/pdf', 100, adm);
      insert into public.offer_letters (id, employee_id, status, created_by, agreement_type, title) values (o, '${employeeId}', 'draft', adm, 'independent_contractor_agreement', 'ICA');
      insert into public.offer_letter_versions (id, offer_id, version_no, body_md, document_version_id, issued_by, checksum) values (v, o, 1, '# ICA', dv, adm, 'abc');
      update public.offer_letters set status = 'issued', current_version_id = v where id = o;
      perform set_config('app.offer_response', o::text, true);
      update public.offer_letters set status = 'accepted', responded_version_id = v, responded_at = now() where id = o;
      for i in 1..3 loop
        insert into public.attendance_days (employee_id, work_date, status, needs_evaluation) values ('${employeeId}', date '${prev}-01' + i, 'approved', false);
        insert into public.attendance_day_versions (employee_id, work_date, net_min, break_min, status) values ('${employeeId}', date '${prev}-01' + i, 480, 30, 'approved') returning id into vv;
        update public.attendance_days set current_version_id = vv where employee_id = '${employeeId}' and work_date = date '${prev}-01' + i;
      end loop;
    end $$;`);
});

test.afterAll(async () => {
  if (orgBefore) {
    psql(`update public.org_settings set legal_name = j->>'l', company_address = j->>'a', registered_country = j->>'c', signatory_name = j->>'s'
          from (select '${orgBefore.replaceAll("'", "''")}'::jsonb as j) x`);
  }
  if (employeeId) {
    wipe(employeeId);
    await cleanUpEmployees([employeeId]);
  }
});

async function requestPayment(page: import("@playwright/test").Page, linkName: string) {
  await signInStaff(page, username, E2E_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");
  await page.goto(`${STAFF_ORIGIN}/payments?month=${prev}`);
  await page.getByRole("link", { name: linkName }).click();
  await expect(page.getByText("Unapproved days aren't included.")).toBeVisible();
  await page.getByRole("button", { name: "Preview invoice" }).click();
  await expect(page.getByTestId("invoice-total")).toHaveText("BDT 3,750.00");
  await page.getByLabel("I confirm these details are accurate").check();
  await page.getByRole("button", { name: "Submit invoice" }).click();
  await expect(page).toHaveURL(new RegExp(`/payments\\?month=${prev}`));
}

async function openInvoice(page: import("@playwright/test").Page, number: string) {
  await page.goto(`${ADMIN_ORIGIN}/finance?tab=invoices&q=${number}`);
  await page.getByRole("link", { name: number }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(number);
}

test("a contractor sees approved hours and the estimated fee on Payments", async ({ page }) => {
  await signInStaff(page, username, E2E_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");
  await page.goto(`${STAFF_ORIGIN}/payments`);
  await expect(page.getByRole("heading", { name: "Payments" })).toBeVisible();
  await expect(page.getByTestId("approved-hours")).toHaveText("8.00 h");
  await expect(page.getByTestId("estimated-total")).toHaveText("BDT 1,250.00");
  await expect(page.getByRole("button", { name: /Request payment \(opens/ })).toBeDisabled();
});

test("a contractor requests payment; the admin asks for changes; the resubmission is approved", async ({ page, browser }) => {
  const first = `KM-${code}-${prev}-001`;
  const second = `KM-${code}-${prev}-002`;
  await requestPayment(page, "Request payment");
  await expect(page.getByTestId("my-invoices")).toContainText(first);
  await expect(page.getByTestId("my-invoices")).toContainText("Submitted");

  const admin = await (await browser.newContext()).newPage();
  await signInAdmin(admin);
  await openInvoice(admin, first);
  await expect(admin.getByTestId("invoice-status")).toHaveText("Submitted");
  await admin.getByRole("button", { name: "Request changes" }).click();
  await admin.getByLabel("Reason").fill("Please add the project code");
  await admin.locator("form").getByRole("button", { name: "Request changes" }).click();
  await expect(admin.getByTestId("invoice-status")).toHaveText("Changes requested");

  const again = await (await browser.newContext()).newPage();
  await requestPayment(again, "Resubmit invoice");
  await expect(again.getByTestId("my-invoices")).toContainText(second);
  await expect(again.getByTestId("my-invoices")).toContainText("Changes requested: Please add the project code");

  await openInvoice(admin, second);
  await admin.getByRole("button", { name: "Approve for payment" }).click();
  await expect(admin.getByTestId("invoice-status")).toHaveText("Approved for payment");
  await admin.goto(`${ADMIN_ORIGIN}/finance`);
  await expect(admin.getByTestId("overview-BDT")).toContainText("Approved");
});

test("the admin pays the invoice in two parts; the contractor downloads the confirmation and acknowledges", async ({ page, browser }) => {
  const number = `KM-${code}-${prev}-002`;
  const admin = await (await browser.newContext()).newPage();
  await signInAdmin(admin);
  const pay = async (amount: string, status: string) => {
    await openInvoice(admin, number);
    await admin.getByRole("button", { name: "Record payment" }).click();
    await admin.getByLabel("Amount sent (BDT)").fill(amount);
    await admin.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
    await expect(admin.getByTestId("invoice-status")).toHaveText(status);
  };
  await pay("1000.00", "Partially paid");
  await pay("2750.00", "Paid");
  await expect(admin.getByTestId(`payment-PC-${number}-1`)).toContainText("Recorded by admin");

  await signInStaff(page, username, E2E_EMPLOYEE_PASSWORD);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");
  await page.goto(`${STAFF_ORIGIN}/payments/history`);
  const row = page.getByTestId(`payment-PC-${number}-1`);
  const href = await row.getByRole("link", { name: "Confirmation PDF" }).getAttribute("href");
  const res = await page.request.get(`${STAFF_ORIGIN}${href}`, { maxRedirects: 5 });
  expect(res.ok()).toBe(true);
  await row.getByRole("button", { name: "I received this payment" }).click();
  await expect(row.getByTestId("verification")).toHaveText("Receipt confirmed by you");
});

test("the admin sees the finance report totals per currency, a CSV download and the retention policies", async ({ browser }) => {
  const admin = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await signInAdmin(admin);
  await admin.goto(`${ADMIN_ORIGIN}/reports`);
  await expect(admin.getByTestId("totals-BDT")).toContainText("Invoiced");
  const res = await admin.request.get(`${ADMIN_ORIGIN}/api/reports/payments?from=${prev}-01&to=2099-12-31`);
  expect(res.headers()["content-disposition"]).toContain("attachment");
  expect(res.headers()["cache-control"]).toContain("no-store");
  expect(await res.text()).toContain("confirmation_no");
  await admin.goto(`${ADMIN_ORIGIN}/settings?tab=retention`);
  await expect(admin.getByTestId("retention-table")).toContainText("invoices");
});

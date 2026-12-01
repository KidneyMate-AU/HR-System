import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveDownload } from "@/lib/documents/service";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import type { Database } from "@/lib/database.types";
import { prepareInvoiceWith, runInvoiceSweep, submitInvoiceWith } from "@/lib/finance/invoice-service";
import { seededAdminClient } from "../support/admin-client";
import { deleteEmployees } from "../support/cleanup";
import { INVOICE_NUMBER_FIXTURES } from "../support/invoice-number-fixtures";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
const tag = randomUUID().slice(0, 6);
const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:55322/postgres";
const PASSWORD = `Pw-${tag}-Aa1!x`;
const ids: string[] = [];
const psql = (sql: string) => execFileSync("psql", [DB_URL, "-v", "ON_ERROR_STOP=1", "-qAt", "-c", sql], { stdio: "pipe" }).toString().trim();
let orgBefore: string;

async function contractor(name: string) {
  const admin = await seededAdminClient();
  const { data: dept } = await db.from("departments").select("id").is("archived_at", null).limit(1).single();
  const email = `zzinv.${name}.${tag}@kidneymate.test`;
  const code = `ZI${name}${tag}`.toUpperCase();
  const res = await createEmployeeRecord(
    db,
    { fullName: `Inv ${name}`, email, employeeCode: code, jobTitle: "Test", departmentId: dept!.id, startDate: "2026-01-01" },
    admin.id,
  );
  if (!res.ok) throw new Error(res.error);
  ids.push(res.employeeId);
  await db.auth.admin.updateUserById(res.employeeId, { ban_duration: "none", password: PASSWORD });
  await db.from("app_users").update({ status: "active" }).eq("id", res.employeeId);
  await db.from("employees").update({ engagement_type: "contractor" }).eq("id", res.employeeId);
  const { error } = await db.from("service_fee_terms").insert({
    employee_id: res.employeeId, effective_from: "2026-01-01", method: "proportional_monthly", monthly_fee: "25000", currency: "BDT",
    monthly_target_hours: "160", target_basis: "fixed", reason: "Test terms",
  } as never);
  if (error) throw error;
  // An accepted contractor agreement (as the owner, setting the response marker the RPC would set).
  psql(`do $$ declare d uuid := gen_random_uuid(); dv uuid := gen_random_uuid(); o uuid := gen_random_uuid(); v uuid := gen_random_uuid();
    begin
      insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by) values (d, '${res.employeeId}', 'contractor_agreement', 'ICA', true, '${admin.id}');
      insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by) values (dv, d, 1, 'zi/' || d || '/v1.pdf', 'application/pdf', 100, '${admin.id}');
      insert into public.offer_letters (id, employee_id, status, created_by, agreement_type, title) values (o, '${res.employeeId}', 'draft', '${admin.id}', 'independent_contractor_agreement', 'ICA');
      insert into public.offer_letter_versions (id, offer_id, version_no, body_md, document_version_id, issued_by, checksum) values (v, o, 1, '# ICA', dv, '${admin.id}', 'abc');
      update public.offer_letters set status = 'issued', current_version_id = v where id = o;
      perform set_config('app.offer_response', o::text, true);
      update public.offer_letters set status = 'accepted', responded_version_id = v, responded_at = now() where id = o;
    end $$;`);
  const c = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { error: e2 } = await c.auth.signInWithPassword({ email, password: PASSWORD });
  if (e2) throw e2;
  return { id: res.employeeId, code, client: c };
}

let a: Awaited<ReturnType<typeof contractor>>;
let b: Awaited<ReturnType<typeof contractor>>;

beforeAll(async () => {
  orgBefore = psql(`select json_build_object('l', legal_name, 'a', company_address, 'c', registered_country, 's', signatory_name) from public.org_settings`);
  psql(`update public.org_settings set legal_name = coalesce(legal_name, 'KidneyMate Pty Ltd'), company_address = coalesce(company_address, '1 Test St'),
        registered_country = coalesce(registered_country, 'AU'), signatory_name = coalesce(signatory_name, 'Signer')`);
  a = await contractor("a");
  b = await contractor("b");
  psql(`do $$ declare v uuid; i int; begin for i in 0..9 loop
      insert into public.attendance_days (employee_id, work_date, status, needs_evaluation) values ('${a.id}', date '2026-10-01' + i, 'approved', false);
      insert into public.attendance_day_versions (employee_id, work_date, net_min, break_min, status) values ('${a.id}', date '2026-10-01' + i, 480, 30, 'approved') returning id into v;
      update public.attendance_days set current_version_id = v where employee_id = '${a.id}' and work_date = date '2026-10-01' + i;
    end loop; end $$;`);
});

afterAll(async () => {
  const list = `'{${ids.join(",")}}'::uuid[]`;
  psql(`set session_replication_role = replica;
    delete from public.notifications n using public.invoices i where i.employee_id = any(${list}) and n.dedupe_key like 'invoice:' || i.id || ':%';
    delete from public.outbound_messages m using public.invoices i where i.employee_id = any(${list}) and m.dedupe_key like '%:invoice:' || i.id || ':%';
    delete from public.payments where invoice_id in (select id from public.invoices where employee_id = any(${list}));
    delete from public.invoice_events where invoice_id in (select id from public.invoices where employee_id = any(${list}));
    delete from public.invoice_adjustments where invoice_id in (select id from public.invoices where employee_id = any(${list}));
    delete from public.invoice_lines where invoice_id in (select id from public.invoices where employee_id = any(${list}));
    delete from public.invoices where employee_id = any(${list});
    delete from public.invoice_sequences where employee_id = any(${list});
    delete from public.service_fee_terms where employee_id = any(${list});
    delete from public.attendance_days where employee_id = any(${list});
    delete from public.attendance_day_versions where employee_id = any(${list});`);
  psql(`update public.org_settings set legal_name = j->>'l', company_address = j->>'a', registered_country = j->>'c', signatory_name = j->>'s'
        from (select '${orgBefore.replaceAll("'", "''")}'::jsonb as j) x`);
  await deleteEmployees(db, ids);
});

describe("invoice numbers", () => {
  it("the SQL renderer matches the shared fixtures", async () => {
    for (const f of INVOICE_NUMBER_FIXTURES) {
      const { data, error } = await db.rpc("render_invoice_number", { p_pattern: f.pattern, p_code: f.code, p_period_end: f.periodEnd, p_seq: f.seq });
      expect(error).toBeNull();
      expect(data).toBe(f.want);
    }
  });
});

describe("request payment", () => {
  let invoiceId: string;

  it("prepares, submits once, and stores PDFs only the owner can open", async () => {
    const key = randomUUID();
    const prep = await prepareInvoiceWith(a.client, { month: "2026-10", kind: "standard", reimbursements: [], idempotencyKey: key });
    expect(prep.ok).toBe(true);
    if (!prep.ok || !prep.preview) throw new Error("no preview");
    invoiceId = prep.preview.id;
    expect(prep.preview.total).toBe("12500.00");

    const deps = { user: a.client, service: db };
    const [first, second] = await Promise.all([
      submitInvoiceWith(deps, { invoiceId, statementTotal: prep.preview.statementTotal }),
      submitInvoiceWith(deps, { invoiceId, statementTotal: prep.preview.statementTotal }),
    ]);
    expect(first).toEqual({ ok: true, number: `KM-${a.code}-2026-10-001` });
    expect(second).toEqual(first);
    const again = await prepareInvoiceWith(a.client, { month: "2026-10", kind: "standard", reimbursements: [], idempotencyKey: key });
    expect(again.ok && again.preview?.id).toBe(invoiceId);
    const { count } = await db.from("invoices").select("id", { count: "exact", head: true }).eq("employee_id", a.id);
    expect(count).toBe(1);

    const { data: inv } = await db.from("invoices").select("status, document_version_id, statement_document_version_id").eq("id", invoiceId).single();
    expect(inv?.status).toBe("submitted");
    expect(inv?.document_version_id).toBeTruthy();
    expect(inv?.statement_document_version_id).toBeTruthy();
    expect(await resolveDownload(inv!.document_version_id!, a.client)).not.toBeNull();
    expect(await resolveDownload(inv!.statement_document_version_id!, a.client)).not.toBeNull();
    expect(await resolveDownload(inv!.document_version_id!, b.client)).toBeNull();
    expect(await resolveDownload(inv!.statement_document_version_id!, b.client)).toBeNull();
  });

  it("another contractor can neither submit nor read the invoice", async () => {
    expect(await submitInvoiceWith({ user: b.client, service: db }, { invoiceId, statementTotal: "12500.00" })).toEqual({ ok: false, error: "You can't do that." });
    const { data } = await b.client.from("invoices").select("id").eq("id", invoiceId);
    expect(data).toEqual([]);
  });
});

describe("cron sweep", () => {
  it("finds no pending PDFs for a fully stored invoice and sends one overdue notice per day", async () => {
    const res = await runInvoiceSweep(db, new Date("2027-06-01T06:00:00Z"));
    expect(res.pdfs).toBe(0);
    const { data: inv } = await db.from("invoices").select("id").eq("employee_id", a.id).single();
    const { data: admins } = await db.from("app_users").select("id").eq("role", "admin").eq("status", "active");
    const { count } = await db.from("notifications").select("id", { count: "exact", head: true })
      .eq("dedupe_key", `invoice:${inv!.id}:overdue:2027-06-01`);
    expect(count).toBe(admins!.length);
    await runInvoiceSweep(db, new Date("2027-06-01T07:00:00Z"));
    const again = await db.from("notifications").select("id", { count: "exact", head: true }).eq("dedupe_key", `invoice:${inv!.id}:overdue:2027-06-01`);
    expect(again.count).toBe(admins!.length);
    await db.from("notifications").delete().like("dedupe_key", `invoice:${inv!.id}:%`);
  });
});

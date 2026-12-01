import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveDownload } from "@/lib/documents/service";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import type { Database } from "@/lib/database.types";
import { prepareInvoiceWith, submitInvoiceWith } from "@/lib/finance/invoice-service";
import { acknowledgePaymentWith, recordPaymentWith } from "@/lib/finance/payment-service";
import { seededAdminClient } from "../support/admin-client";
import { deleteEmployees } from "../support/cleanup";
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
  const email = `zzpay.${name}.${tag}@kidneymate.test`;
  const code = `ZP${name}${tag}`.toUpperCase();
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
      insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by) values (dv, d, 1, 'zp/' || d || '/v1.pdf', 'application/pdf', 100, '${admin.id}');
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


describe("payments", () => {
  let invoiceId: string;
  let admin: Awaited<ReturnType<typeof seededAdminClient>>;
  const today = new Date().toISOString().slice(0, 10);
  const base = (over: object = {}) => ({ invoiceId, paidOn: today, method: "bank_transfer" as const, amountSent: "5000.00", currency: "BDT", idempotencyKey: randomUUID(), ...over });

  it("an approved invoice takes a partial payment, then the rest, each with a confirmation PDF", async () => {
    admin = await seededAdminClient();
    const prep = await prepareInvoiceWith(a.client, { month: "2026-10", kind: "standard", reimbursements: [], idempotencyKey: randomUUID() });
    if (!prep.ok || !prep.preview) throw new Error("no preview");
    invoiceId = prep.preview.id;
    expect(prep.preview.total).toBe("12500.00");
    await submitInvoiceWith({ user: a.client, service: db }, { invoiceId, statementTotal: prep.preview.statementTotal });

    // Refused while unapproved.
    expect(await recordPaymentWith({ user: admin.client, service: db }, base())).toMatchObject({ ok: false });
    await admin.client.rpc("review_invoice", { p_invoice: invoiceId, p_action: "start_review" });
    await admin.client.rpc("review_invoice", { p_invoice: invoiceId, p_action: "approve" });

    expect(await recordPaymentWith({ user: admin.client, service: db }, base({ currency: "AUD" }))).toMatchObject({ ok: false });
    expect(await recordPaymentWith({ user: admin.client, service: db }, base({ amountSent: "12500.01" }))).toMatchObject({ ok: false, error: expect.stringContaining("exceeds") });
    expect(await recordPaymentWith({ user: a.client, service: db }, base())).toMatchObject({ ok: false });

    const key = randomUUID();
    expect(await recordPaymentWith({ user: admin.client, service: db }, base({ amountSent: "5000.00", idempotencyKey: key }))).toEqual({ ok: true });
    expect(await recordPaymentWith({ user: admin.client, service: db }, base({ amountSent: "5000.00", idempotencyKey: key }))).toEqual({ ok: true });
    expect(await recordPaymentWith({ user: admin.client, service: db }, base({ amountSent: "7500.00" }))).toEqual({ ok: true });

    const { data: inv } = await db.from("invoices").select("status, outstanding").eq("id", invoiceId).single();
    expect(inv).toEqual({ status: "paid", outstanding: "0.00" });
    const { data: pays } = await db.from("payments").select("id, confirmation_no, confirmation_document_version_id").eq("invoice_id", invoiceId).order("confirmation_no");
    expect(pays).toHaveLength(2);
    expect(pays![0]!.confirmation_no).toBe(`PC-KM-${a.code}-2026-10-001-1`);
    for (const p of pays!) {
      expect(p.confirmation_document_version_id).toBeTruthy();
      expect(await resolveDownload(p.confirmation_document_version_id!, a.client)).not.toBeNull();
      // Another contractor gets nothing, which the document route turns into a 404.
      expect(await resolveDownload(p.confirmation_document_version_id!, b.client)).toBeNull();
    }
  });

  it("the contractor acknowledges one payment and disputes the other; another contractor can do neither", async () => {
    const { data: pays } = await db.from("payments").select("id").eq("invoice_id", invoiceId).order("confirmation_no");
    const [p1, p2] = pays!;
    expect(await acknowledgePaymentWith(b.client, { id: p1!.id, ok: true })).toEqual({ ok: false, error: "You can't do that." });
    expect((await b.client.from("payments").select("id").eq("invoice_id", invoiceId)).data).toEqual([]);
    expect(await acknowledgePaymentWith(a.client, { id: p1!.id, ok: false })).toMatchObject({ ok: false });
    expect(await acknowledgePaymentWith(a.client, { id: p1!.id, ok: true })).toEqual({ ok: true });
    expect(await acknowledgePaymentWith(a.client, { id: p2!.id, ok: false, note: "Only part arrived" })).toEqual({ ok: true });
    const { data: after } = await db.from("payments").select("verification").eq("invoice_id", invoiceId).order("confirmation_no");
    expect(after!.map((r) => r.verification)).toEqual(["acknowledged", "disputed"]);
    const { count } = await db.from("notifications").select("id", { count: "exact", head: true }).eq("dedupe_key", `payment:${p2!.id}:disputed`);
    expect(count).toBeGreaterThan(0);
  });
});

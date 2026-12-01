begin;
select plan(49);

select tests.create_user('p5pa@t.test', 'employee', 'active', 'P5PA') as a \gset
select tests.create_user('p5pb@t.test', 'employee', 'active', 'P5PB') as b \gset
select tests.create_user('p5padm@t.test', 'admin', 'active', 'P5PAdmin') as adm \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
insert into public.employees (id, employee_code, job_title, department_id, start_date, engagement_type, legal_name)
select u, c, 'Dev', dp.id, '2025-01-01', 'contractor', 'Legal ' || c
  from public.departments dp, (values (:'a'::uuid, 'TSTP001'), (:'b'::uuid, 'TSTP002')) v(u, c)
 where lower(dp.name) = 'development';

update public.org_settings
   set legal_name = 'KidneyMate Pty Ltd', company_address = '1 Test St', registered_country = 'AU', signatory_name = 'Signer',
       invoice_request_opens_days_before = 0, invoice_number_pattern = 'KM-{contractorCode}-{YYYY}-{MM}-{seq:3}',
       default_payment_terms_days = 14;

create function pg_temp.day(p_emp uuid, p_date date, p_status public.attendance_day_status, p_net int)
returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.attendance_days (employee_id, work_date, status, needs_evaluation) values (p_emp, p_date, p_status, false)
  on conflict (employee_id, work_date) do update set status = excluded.status;
  insert into public.attendance_day_versions (employee_id, work_date, net_min, break_min, status)
  values (p_emp, p_date, p_net, 30, p_status) returning id into v;
  update public.attendance_days set current_version_id = v where employee_id = p_emp and work_date = p_date;
end $$;

-- C§10: BDT 25,000 / 160 h proportional; 120 approved hours in October = 18,750.00.
insert into public.service_fee_terms (employee_id, effective_from, method, monthly_fee, currency, monthly_target_hours, target_basis, reason)
values (:'a', '2026-01-01', 'proportional_monthly', 25000, 'BDT', 160, 'fixed', 'Initial contract terms'),
       (:'b', '2026-01-01', 'proportional_monthly', 25000, 'BDT', 160, 'fixed', 'Initial contract terms');
-- 150 approved hours in October (18 x 8 h + 6 h) = 23,437.50 for both.
select pg_temp.day(u, ('2026-10-01'::date + i), 'approved', case when i = 18 then 360 else 480 end)
  from (values (:'a'::uuid), (:'b'::uuid)) v(u), generate_series(0, 18) i;

-- Accepted contractor agreements.
create function pg_temp.agreement(p_emp uuid, p_adm uuid, p_accept boolean)
returns uuid language plpgsql as $$
declare d uuid := gen_random_uuid(); dv uuid := gen_random_uuid(); o uuid := gen_random_uuid(); v uuid := gen_random_uuid();
begin
  insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by)
  values (d, p_emp, 'contractor_agreement', 'ICA', true, p_adm);
  insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
  values (dv, d, 1, 'i/' || d || '/v1.pdf', 'application/pdf', 2000, p_adm);
  insert into public.offer_letters (id, employee_id, status, created_by, agreement_type, title)
  values (o, p_emp, 'draft', p_adm, 'independent_contractor_agreement', 'Independent Contractor Agreement');
  insert into public.offer_letter_versions (id, offer_id, version_no, body_md, document_version_id, issued_by, checksum)
  values (v, o, 1, '# ICA', dv, p_adm, 'abcdef0123456789');
  update public.offer_letters set status = 'issued', current_version_id = v where id = o;
  if p_accept then
    perform set_config('app.offer_response', o::text, true);
    update public.offer_letters set status = 'accepted', responded_version_id = v, responded_at = now() where id = o;
    perform set_config('app.offer_response', '', true);
  end if;
  return v;
end $$;
select pg_temp.agreement(:'a', :'adm', true) as agr_a \gset
select pg_temp.agreement(:'b', :'adm', true) as agr_b \gset


-- Approved invoices: A pays in two parts, B has an adjustment.
select tests.authenticate_as(:'a'::uuid);
select public.prepare_invoice('2026-10-01', '2026-10-31', 'standard', '[]', gen_random_uuid()) as ia \gset
select is(public.submit_invoice(:'ia', 23437.50), 'KM-TSTP001-2026-10-001', 'A submits 150 h = 23,437.50');
select tests.authenticate_as(:'b'::uuid);
select public.prepare_invoice('2026-10-01', '2026-10-31', 'standard', '[]', gen_random_uuid()) as ib \gset
select public.submit_invoice(:'ib', 23437.50) is not null as sub_b \gset

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok(format($q$select public.record_payment(%L, current_date, 'bank_transfer', 100, 'BDT')$q$, :'ia'), '55000', null,
  'a payment against a submitted (unapproved) invoice is refused');
select public.review_invoice(:'ia', 'start_review');
select public.review_invoice(:'ia', 'approve');
select public.review_invoice(:'ib', 'start_review');
select public.record_invoice_adjustment(:'ib', -437.50, 'Agreed deduction');
select public.review_invoice(:'ib', 'approve');

select throws_ok(format($q$select public.record_payment(%L, current_date, 'bank_transfer', 100, 'AUD')$q$, :'ia'), '22023', null,
  'a currency mismatch is refused');
select throws_ok(format($q$select public.record_payment(%L, current_date, 'bank_transfer', 23437.51, 'BDT')$q$, :'ia'), '22023', null,
  'an overpayment is refused');
select throws_ok(format($q$select public.record_payment(%L, current_date, 'bank_transfer', 0, 'BDT')$q$, :'ia'), '22023', null,
  'a zero amount is refused');
select throws_ok(format($q$select public.record_payment(%L, current_date + 2, 'bank_transfer', 100, 'BDT')$q$, :'ia'), '22023', null,
  'a payment date in the future is refused');
select throws_ok(format($q$select public.record_payment(%L, current_date, 'bank_transfer', 100, 'BDT', 100.005, 'USD')$q$, :'ia'), '22023', null,
  'amount_received with 3 decimals is refused');
select throws_ok(format($q$select public.record_payment(%L, current_date, 'bank_transfer', 100, 'BDT', null, null, 5.001)$q$, :'ia'), '22023', null,
  'aud_debited with 3 decimals is refused');
select throws_ok(format($q$select public.record_payment(%L, current_date, 'bank_transfer', 100, 'BDT', null, null, null, 0.123456789)$q$, :'ia'), '22023', null,
  'an fx rate with 9 decimals is refused');
select throws_ok(format($q$select public.record_payment(%L, current_date, 'bank_transfer', 100, 'BDT', null, null, null, null, 1.234, 'AUD')$q$, :'ia'), '22023', null,
  'fees with 3 decimals are refused');
select public.record_payment(:'ia', current_date, 'bank_transfer', 10000, 'BDT', null, null, null, null, null, null, 'TX-1', 'first part',
  '00000000-0000-4000-a000-00000000b001') as p1 \gset
select throws_ok(format($q$select public.record_payment(%L, current_date, 'bank_transfer', 100, 'BDT', null, null, null, null, null, null, null, null, '00000000-0000-4000-a000-00000000b001')$q$, :'ib'),
  '23505', null, 'a key used on another invoice never returns that invoice''s payment');
select results_eq(format($q$select status::text, public.invoice_outstanding(id)::text from public.invoices where id = %L$q$, :'ia'),
  $$values ('partially_paid', '13437.50')$$, '10,000 of 23,437.50 leaves partially_paid with 13,437.50 outstanding');
select is(public.record_payment(:'ia', current_date, 'bank_transfer', 10000, 'BDT', null, null, null, null, null, null, 'TX-1', 'first part',
  '00000000-0000-4000-a000-00000000b001'), :'p1'::uuid, 'an idempotent retry returns the same payment');
select is((select count(*)::int from public.payments where invoice_id = :'ia'), 1, 'and creates no second row');
select is((select confirmation_no from public.payments where id = :'p1'), 'PC-KM-TSTP001-2026-10-001-1', 'confirmation number PC-<invoice>-1');
select is(public.payment_outstanding_after(:'p1')::text, '13437.50', 'the balance after payment 1');
select throws_ok(format($q$select public.record_payment(%L, current_date, 'wise', 13437.51, 'BDT')$q$, :'ia'), '22023', 'The payment exceeds the outstanding balance of 13437.50.',
  'paying more than the remainder is refused');
select public.record_payment(:'ia', current_date, 'wise', 13437.50, 'BDT', 110, 'USD', 160.25, 0.0123, 2.50, 'AUD', 'WISE-9', null, gen_random_uuid()) as p2 \gset
select results_eq(format($q$select status::text, public.invoice_outstanding(id)::text from public.invoices where id = %L$q$, :'ia'),
  $$values ('paid', '0.00')$$, 'the remaining 13,437.50 makes it paid with 0 outstanding');
select is((select confirmation_no from public.payments where id = :'p2'), 'PC-KM-TSTP001-2026-10-001-2', 'second confirmation number');
select throws_ok(format($q$select public.record_payment(%L, current_date, 'bank_transfer', 1, 'BDT')$q$, :'ia'), '55000', null,
  'a paid invoice takes no more payments');
select is((select count(*)::int from public.invoice_events where invoice_id = :'ia' and to_status in ('partially_paid', 'paid')), 2, 'both payments are in the history');

select is(public.invoice_amount_due(:'ib')::text, '23000.00', 'B: the −437.50 adjustment gives 23,000.00 due');
select public.record_payment(:'ib', current_date, 'bank_transfer', 23000, 'BDT') as p3 \gset
select results_eq(format($q$select status::text, public.invoice_outstanding(id)::text from public.invoices where id = %L$q$, :'ib'),
  $$values ('paid', '0.00')$$, 'B: 23,000.00 is enough to reach paid');
select is((select paid_this_month from public.finance_overview() where currency = 'BDT'),
  (select coalesce(sum(amount_sent), 0)::numeric(14,2)::text from public.payments where currency = 'BDT'
    and date_trunc('month', paid_on) = date_trunc('month', current_date)), 'the overview fills paid this month from payments');

-- Admins verify; only once.
select lives_ok(format($q$select public.verify_payment(%L)$q$, :'p1'), 'an admin verifies a recorded payment');
select throws_ok(format($q$select public.verify_payment(%L)$q$, :'p1'), '55000', null, 'a verified payment cannot be verified again');

-- Money is immutable (as the owner, so only the trigger applies).
select tests.clear_authentication();
select throws_ok(format($q$update public.payments set amount_sent = 1 where id = %L$q$, :'p1'), '55000', null, 'amount_sent cannot be updated');
select throws_ok(format($q$update public.payments set paid_on = '2020-01-01' where id = %L$q$, :'p1'), '55000', null, 'paid_on cannot be updated');
select throws_ok(format($q$delete from public.payments where id = %L$q$, :'p1'), '55000', null, 'a payment cannot be deleted');
insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by)
values ('00000000-0000-4000-a000-0000000000e1', :'a', 'payment_confirmation', 'PC', true, :'adm');
insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
values ('00000000-0000-4000-a000-0000000000e2', '00000000-0000-4000-a000-0000000000e1', 1, 'p/c/v1.pdf', 'application/pdf', 100, :'adm'),
       ('00000000-0000-4000-a000-0000000000e3', '00000000-0000-4000-a000-0000000000e1', 2, 'p/c/v2.pdf', 'application/pdf', 100, :'adm');
set local role service_role;
select lives_ok(format($q$update public.payments set confirmation_document_version_id = '00000000-0000-4000-a000-0000000000e2' where id = %L$q$, :'p1'),
  'the confirmation can be linked once');
select throws_ok(format($q$update public.payments set confirmation_document_version_id = '00000000-0000-4000-a000-0000000000e3' where id = %L$q$, :'p1'),
  '55000', null, 'and never replaced');
select throws_ok(format($q$update public.payments set amount_sent = 1 where id = %L$q$, :'p1'), '42501', null, 'service_role cannot touch money columns');
reset role;

-- Contractor isolation and acknowledgement.
select tests.authenticate_as(:'b'::uuid);
select is((select count(*)::int from public.payments where id in (:'p1', :'p2')), 0, 'B cannot select A''s payments');
select throws_ok(format($q$select public.acknowledge_payment(%L, true)$q$, :'p1'), '42501', null, 'B cannot acknowledge A''s payment');
select throws_ok(format($q$select public.verify_payment(%L)$q$, :'p3'), '42501', null, 'a contractor cannot verify');
select throws_ok(format($q$select public.record_payment(%L, current_date, 'other', 1, 'BDT')$q$, :'ib'), '42501', null, 'a contractor cannot record a payment');
select throws_ok(format($q$insert into public.payments (invoice_id, confirmation_no, paid_on, method, amount_sent, currency) values (%L, 'x', current_date, 'other', 1, 'BDT')$q$, :'ib'),
  '42501', null, 'a contractor cannot insert a payment');
select tests.authenticate_as(:'a'::uuid);
select is((select count(*)::int from public.payments where invoice_id = :'ia'), 2, 'A sees both of their payments');
select throws_ok(format($q$select public.acknowledge_payment(%L, false, null)$q$, :'p1'), '22023', null, 'a discrepancy needs a note');
select lives_ok(format($q$select public.acknowledge_payment(%L, true)$q$, :'p1'), 'A acknowledges the verified payment');
select results_eq(format($q$select verification::text, contractor_ack_at is not null from public.payments where id = %L$q$, :'p1'),
  $$values ('acknowledged', true)$$, 'it is acknowledged with a timestamp');
select throws_ok(format($q$select public.acknowledge_payment(%L, true)$q$, :'p1'), '55000', null, 'an answered payment cannot be answered again');
select lives_ok(format($q$select public.acknowledge_payment(%L, false, 'Only 13,000 arrived')$q$, :'p2'), 'A reports a discrepancy with a note');
select results_eq(format($q$select verification::text, discrepancy_note from public.payments where id = %L$q$, :'p2'),
  $$values ('disputed', 'Only 13,000 arrived')$$, 'it is disputed with the note');

-- History survives offboarding.
select tests.clear_authentication();
update public.app_users set status = 'archived' where id = :'a';
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select is((select count(*)::int from public.invoices where employee_id = :'a'), 1, 'with A archived, an admin still reads their invoices');
select is((select count(*)::int from public.payments where invoice_id = :'ia'), 2, 'and their payments');
select tests.authenticate_as(:'a'::uuid);
select throws_ok($q$select notes from public.payments$q$, '42501', null, 'a contractor cannot read the admin-only payment columns');
select lives_ok($q$select id, amount_sent, recorded_at from public.payments$q$, 'but can read the history columns');
select is((select count(*)::int from public.payments where invoice_id = :'ia'), 0, 'while the archived contractor reads nothing');
select tests.clear_authentication();

select * from finish();
rollback;

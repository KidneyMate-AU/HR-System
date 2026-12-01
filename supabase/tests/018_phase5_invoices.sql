begin;
select plan(51);

select tests.create_user('p5ia@t.test', 'employee', 'active', 'P5IA') as a \gset
select tests.create_user('p5ib@t.test', 'employee', 'active', 'P5IB') as b \gset
select tests.create_user('p5iadm@t.test', 'admin', 'active', 'P5IAdmin') as adm \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
insert into public.employees (id, employee_code, job_title, department_id, start_date, engagement_type, legal_name)
select u, c, 'Dev', dp.id, '2025-01-01', 'contractor', 'Legal ' || c
  from public.departments dp, (values (:'a'::uuid, 'TSTI001'), (:'b'::uuid, 'TSTI002')) v(u, c)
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
select pg_temp.day(:'a', ('2026-10-01'::date + i), 'approved', 480) from generate_series(0, 14) i;
select pg_temp.day(:'a', '2026-10-30', 'pending_review', 480);
select pg_temp.day(:'b', '2026-09-01', 'approved', 480);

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
select pg_temp.agreement(:'b', :'adm', false) as agr_b \gset

-- Number rendering (same fixtures as tests/unit/invoice-number.test.ts).
select is(public.render_invoice_number('KM-{contractorCode}-{YYYY}-{MM}-{seq:4}-{foo}', 'C1', '2026-12-31', 7),
  'KM-C1-2026-12-0007-{foo}', 'seq:4 pads to four digits and unknown tokens stay literal');
select is(public.render_invoice_number('X{seq:2}', 'C', '2026-01-31', 123), 'X123', 'a sequence longer than the width is never truncated');

-- Refusals before any invoice exists.
select tests.authenticate_as(:'b'::uuid);
select throws_ok($$select public.prepare_invoice('2026-09-01', '2026-09-30', 'standard', '[]', gen_random_uuid())$$,
  '55000', 'You need an accepted service agreement before requesting payment.', 'no accepted agreement: refused');
select tests.authenticate_as(:'a'::uuid);
select throws_ok($$select public.prepare_invoice('2026-10-02', '2026-10-31', 'standard', '[]', gen_random_uuid())$$,
  '55000', 'The billing period must be one full calendar month.', 'not a calendar month: refused');
select throws_ok($$select public.prepare_invoice('2027-01-01', '2027-01-31', 'standard', '[]', gen_random_uuid())$$,
  '55000', null, 'a month that has not opened yet is refused');
select throws_ok($$select public.prepare_invoice('2026-10-01', '2026-10-31', 'standard',
  '[{"description":"x","amount":"-5"}]', gen_random_uuid())$$, '22023', null, 'a negative reimbursement is refused');

-- Prepare and submit.
select public.prepare_invoice('2026-10-01', '2026-10-31', 'standard',
  '[{"description":"Software licence","amount":"50.00"}]', '00000000-0000-4000-a000-00000000a001') as inv1 \gset
select results_eq(format($q$select status::text, total::text, kind::text from public.invoices where id = %L$q$, :'inv1'),
  $$values ('draft', '18800.00', 'standard')$$, 'the draft bills approved hours plus the reimbursement');
select results_eq(format($q$select kind::text, hours::text, amount::text from public.invoice_lines where invoice_id = %L order by position$q$, :'inv1'),
  $$values ('base', '120.0000', '18750.00'), ('reimbursement', null, '50.00')$$, 'lines come from the statement, then reimbursements');
select is(public.prepare_invoice('2026-10-01', '2026-10-31', 'standard', '[]', '00000000-0000-4000-a000-00000000a001'),
  :'inv1'::uuid, 'the same idempotency key returns the same draft');
select is((select total::text from public.invoices where id = :'inv1'), '18750.00', 'preparing again replaces the draft contents');

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select is((select count(*)::int from public.invoices where id = :'inv1'), 0, 'admins never see a draft');

select tests.authenticate_as(:'a'::uuid);
select throws_ok(format($q$select public.submit_invoice(%L, 1.00)$q$, :'inv1'), '40001',
  'Your hours changed — review the preview again.', 'a stale statement total is refused');
select is(public.submit_invoice(:'inv1', 18750.00), 'KM-TSTI001-2026-10-001', 'submit assigns KM-<code>-YYYY-MM-001');
select is(public.submit_invoice(:'inv1', 18750.00), 'KM-TSTI001-2026-10-001', 'a double submit returns the same number');
select is((select count(*)::int from public.invoices where employee_id = :'a' and period_start = '2026-10-01'), 1, 'and creates no second invoice');
select is(public.prepare_invoice('2026-10-01', '2026-10-31', 'standard', '[]', '00000000-0000-4000-a000-00000000a001'),
  :'inv1'::uuid, 'a retried prepare with the submitted key returns that invoice');
select throws_ok($$select public.prepare_invoice('2026-10-01', '2026-10-31', 'standard', '[]', gen_random_uuid())$$,
  '55000', 'An invoice for this month has already been submitted.', 'a second standard invoice for the month is refused');
select results_eq(format($q$select status::text, due_date - submitted_at::date, contractor_snapshot->>'bank_last4' is null,
  entity_snapshot->>'legal_name', contractor_snapshot->'agreement'->>'version_no' from public.invoices where id = %L$q$, :'inv1'),
  $$values ('submitted', 14, true, 'KidneyMate Pty Ltd', '1')$$, 'submit freezes the snapshots and the due date');

-- Contractor isolation.
select tests.authenticate_as(:'b'::uuid);
select is((select count(*)::int from public.invoices where id = :'inv1'), 0, 'B cannot read A''s invoice');
select is((select count(*)::int from public.invoice_lines where invoice_id = :'inv1'), 0, 'B cannot read A''s lines');
select is((select count(*)::int from public.invoice_events where invoice_id = :'inv1'), 0, 'B cannot read A''s events');
select throws_ok(format($q$select public.submit_invoice(%L, 18750.00)$q$, :'inv1'), '42501', null, 'B cannot submit A''s invoice');
select throws_ok(format($q$update public.invoices set total = 1 where id = %L$q$, :'inv1'), '42501', null, 'contractors have no update grant');
select tests.authenticate_as(:'a'::uuid);
select throws_ok(format($q$select public.review_invoice(%L, 'approve')$q$, :'inv1'), '42501', null, 'a contractor cannot review');
select tests.clear_authentication();

-- Freeze (as the owner, so only the triggers apply).
select pg_temp.day(:'a', '2026-10-30', 'approved', 480) is null as approved_later \gset
select throws_ok(format($q$update public.invoices set total = 1 where id = %L$q$, :'inv1'), '55000', null, 'total is frozen');
select throws_ok(format($q$update public.invoices set statement_snapshot = '{}' where id = %L$q$, :'inv1'), '55000', null, 'the snapshot is frozen');
select throws_ok(format($q$update public.invoice_lines set amount = 1 where invoice_id = %L$q$, :'inv1'), '55000', null, 'lines are frozen');
select throws_ok(format($q$delete from public.invoice_lines where invoice_id = %L$q$, :'inv1'), '55000', null, 'lines cannot be deleted');
select throws_ok(format($q$update public.invoices set status = 'paid' where id = %L$q$, :'inv1'), '55000', null,
  'status changes need the transition flag');
select throws_ok(format($q$delete from public.invoices where id = %L$q$, :'inv1'), '55000', null, 'a submitted invoice cannot be deleted');
select throws_ok(format($q$insert into public.invoices (employee_id, period_start, period_end, currency, total, statement_snapshot,
  agreement_version_id, idempotency_key) values (%L, '2026-10-01', '2026-10-31', 'BDT', 0, '{}', %L, gen_random_uuid())$q$, :'a', :'agr_a'),
  '23505', null, 'a second live standard invoice for the period violates the unique index');
insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by)
values ('00000000-0000-4000-a000-0000000000d1', :'a', 'invoice', 'Invoice', true, :'a');
insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
values ('00000000-0000-4000-a000-0000000000d2', '00000000-0000-4000-a000-0000000000d1', 1, 'i/inv/v1.pdf', 'application/pdf', 100, :'a'),
       ('00000000-0000-4000-a000-0000000000d3', '00000000-0000-4000-a000-0000000000d1', 2, 'i/inv/v2.pdf', 'application/pdf', 100, :'a');
set local role service_role;
select lives_ok(format($q$update public.invoices set document_version_id = '00000000-0000-4000-a000-0000000000d2' where id = %L$q$, :'inv1'),
  'the PDF can be linked once');
select throws_ok(format($q$update public.invoices set document_version_id = '00000000-0000-4000-a000-0000000000d3' where id = %L$q$, :'inv1'),
  '55000', null, 'and never replaced');
reset role;

-- Admin review.
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select (select id from public.invoice_lines where invoice_id = :'inv1' and position = 1) as line1 \gset
select throws_ok(format($q$select public.review_invoice(%L, 'dispute_line', null, %L)$q$, :'inv1', :'line1'), '22023', null,
  'dispute_line needs a reason');
select lives_ok(format($q$select public.review_invoice(%L, 'dispute_line', 'Day 3 hours look high', %L)$q$, :'inv1', :'line1'),
  'a line can be disputed with a reason');
select results_eq(format($q$select status::text from public.invoices where id = %L$q$, :'inv1'), $$values ('submitted')$$,
  'disputing a line leaves the status');
select is((select count(*)::int from public.invoice_events where invoice_id = :'inv1' and line_id = :'line1'), 1, 'the dispute is in the events');
select lives_ok(format($q$select public.review_invoice(%L, 'start_review')$q$, :'inv1'), 'start review');
select lives_ok(format($q$select public.record_invoice_adjustment(%L, -437.50, 'Agreed deduction')$q$, :'inv1'), 'an adjustment is recorded');
select is(public.invoice_amount_due(:'inv1')::text, '18312.50', 'amount due = total + adjustments');
select throws_ok(format($q$select public.review_invoice(%L, 'request_changes', 'no')$q$, :'inv1'), '22023', null,
  'request_changes needs a note of 5+ characters');
select lives_ok(format($q$select public.review_invoice(%L, 'request_changes', 'Please split the reimbursement')$q$, :'inv1'),
  'changes requested');

-- Resubmission supersedes; a supplementary bills only newly approved hours.
select tests.authenticate_as(:'a'::uuid);
select public.prepare_invoice('2026-10-01', '2026-10-31', 'standard', '[]', gen_random_uuid()) as inv2 \gset
select results_eq(format($q$select status::text from public.invoices where id = %L$q$, :'inv1'), $$values ('cancelled')$$,
  'resubmitting cancels the old invoice');
select is((select supersedes_id from public.invoices where id = :'inv2'), :'inv1'::uuid, 'and links supersedes_id');
select is(public.submit_invoice(:'inv2', 20000.00), 'KM-TSTI001-2026-10-002', 'the replacement gets a new number (it includes 30 Oct)');
select throws_ok($$select public.prepare_invoice('2026-10-01', '2026-10-31', 'supplementary', '[]', gen_random_uuid())$$,
  '55000', 'There are no newly approved hours to invoice.', 'a supplementary with nothing new is refused');
select tests.clear_authentication();
select pg_temp.day(:'a', '2026-10-31', 'approved', 240);
select tests.authenticate_as(:'a'::uuid);
select public.prepare_invoice('2026-10-01', '2026-10-31', 'supplementary', '[]', gen_random_uuid()) as sup \gset
select results_eq(format($q$select kind::text, hours::text, amount::text from public.invoice_lines where invoice_id = %L$q$, :'sup'),
  $$values ('base', '4.0000', '625.00')$$, 'the supplementary bills only the newly approved 4 hours');

-- Illegal transition: paid -> under_review.
select tests.clear_authentication();
select set_config('app.invoice_transition', 'on', true);
update public.invoices set status = 'paid' where id = :'inv2';
select set_config('app.invoice_transition', '', true);
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok(format($q$select public.review_invoice(%L, 'start_review')$q$, :'inv2'), '55000', null, 'paid -> under_review is refused');

-- Review Focus 2: later rate and entity changes never touch the submitted invoice.
select tests.clear_authentication();
select statement_snapshot::text as snap, entity_snapshot::text as ent, contractor_snapshot::text as con, total::text as tot
  from public.invoices where id = :'inv2' \gset
select string_agg(l::text, '|' order by l.position) as lines from public.invoice_lines l where invoice_id = :'inv2' \gset
insert into public.service_fee_terms (employee_id, effective_from, method, monthly_fee, currency, monthly_target_hours, target_basis, reason)
values (:'a', '2026-10-01', 'proportional_monthly', 40000, 'BDT', 160, 'fixed', 'Back-dated rate change');
update public.org_settings set legal_name = 'Renamed Pty Ltd', abn = '12 345 678 901';
select results_eq(format($q$select statement_snapshot::text, entity_snapshot::text, contractor_snapshot::text, total::text
  from public.invoices where id = %L$q$, :'inv2'), format($q$values (%L, %L, %L, %L)$q$, :'snap', :'ent', :'con', :'tot'),
  'the snapshots and total are unchanged');
select is((select string_agg(l::text, '|' order by l.position) from public.invoice_lines l where invoice_id = :'inv2'), :'lines',
  'the lines are unchanged');

-- Entity blockers stop a request.
update public.org_settings set signatory_name = null;
select pg_temp.agreement(:'b', :'adm', true) is null as accepted_b \gset
select tests.authenticate_as(:'b'::uuid);
select throws_ok($$select public.prepare_invoice('2026-09-01', '2026-09-30', 'standard', '[]', gen_random_uuid())$$,
  '55000', 'Payment requests are unavailable until the company''s legal entity details are complete.', 'entity blockers refuse prepare');

select * from finish();
rollback;

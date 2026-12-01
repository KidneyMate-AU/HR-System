begin;
select plan(17);

select tests.create_user('p5ra@t.test', 'employee', 'active', 'P5RA') as a \gset
select tests.create_user('p5rb@t.test', 'employee', 'active', 'P5RB') as b \gset
select tests.create_user('p5radm@t.test', 'admin', 'active', 'P5RAdmin') as adm \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
insert into public.employees (id, employee_code, job_title, department_id, start_date, engagement_type, legal_name)
select u, c, 'Dev', dp.id, '2025-01-01', 'contractor', 'Legal ' || c
  from public.departments dp, (values (:'a'::uuid, 'TSTR001'), (:'b'::uuid, 'TSTR002')) v(u, c)
 where lower(dp.name) = 'development';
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

-- Far-future invoices so shared data can't interfere: FY 2030-07-01..2031-06-30.
create function pg_temp.inv(p_emp uuid, p_agr uuid, p_start date, p_ccy text, p_total numeric, p_no text)
returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.invoices (id, employee_id, period_start, period_end, status, number, currency, total, due_date, statement_snapshot,
    entity_snapshot, contractor_snapshot, agreement_version_id, confirmed_at, submitted_at, idempotency_key)
  values (v, p_emp, p_start, (p_start + interval '1 month - 1 day')::date, 'approved_for_payment', p_no, p_ccy, p_total,
    p_start + 40, '{}', '{}', '{}', p_agr, now(), now(), gen_random_uuid());
  return v;
end $$;
select pg_temp.inv(:'a', :'agr_a', '2031-06-01', 'BDT', 1000, 'R-A-BDT-JUN') as i1 \gset
select pg_temp.inv(:'b', :'agr_b', '2031-06-01', 'AUD', 500, 'R-B-AUD-JUN') as i2 \gset
select pg_temp.inv(:'a', :'agr_a', '2031-07-01', 'BDT', 700, 'R-A-BDT-JUL') as i3 \gset
insert into public.payments (invoice_id, confirmation_no, paid_on, method, amount_sent, currency, aud_debited, fees, fee_currency, recorded_by)
values (:'i1', 'PC-R-1', '2031-06-10', 'wise', 400, 'BDT', 5.50, 1.20, 'AUD', :'adm');

-- Contractors can't run any report.
select tests.authenticate_as(:'a'::uuid);
select throws_ok($$select * from public.report_invoices('2030-07-01', '2031-06-30')$$, '42501', null, 'a contractor cannot run report_invoices');
select throws_ok($$select * from public.report_payments('2030-07-01', '2031-06-30')$$, '42501', null, 'nor report_payments');
select throws_ok($$select * from public.report_service_hours('2030-07-01', '2031-06-30')$$, '42501', null, 'nor report_service_hours');
select throws_ok($$select * from public.report_outstanding('2030-07-01', '2031-06-30')$$, '42501', null, 'nor report_outstanding');
select throws_ok($$select * from public.report_aud_expenditure('2030-07-01', '2031-06-30')$$, '42501', null, 'nor report_aud_expenditure');
select throws_ok($$select * from public.report_totals('2030-07-01', '2031-06-30')$$, '42501', null, 'nor report_totals');
select is((select count(*)::int from public.retention_flags), 0, 'a contractor sees no retention flags');

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select results_eq($$select currency::text, total from public.report_invoices('2031-06-01', '2031-06-30') order by currency$$,
  $$values ('AUD', '500.00'), ('BDT', '1000.00')$$, 'BDT and AUD invoices come back as separate currency rows');
select results_eq($$select currency::text, invoiced, paid, outstanding, aud_debited from public.report_totals('2031-06-01', '2031-06-30') order by currency$$,
  $$values ('AUD', '500.00', '0.00', '500.00', '0.00'), ('BDT', '1000.00', '400.00', '1300.00', '5.50')$$,
  'totals are per currency (outstanding is as of the end date, all invoices); AUD expenditure is the sum of aud_debited only');
select is((select outstanding from public.report_outstanding('2031-06-01', '2031-06-30') where invoice_id = :'i1'),
  public.invoice_outstanding(:'i1')::text, 'the outstanding report matches invoice_outstanding');
select results_eq(format($q$select number from public.report_invoices('2030-07-01', '2031-06-30') where invoice_id in (%L, %L, %L) order by number$q$, :'i1', :'i2', :'i3'),
  $$values ('R-A-BDT-JUN'), ('R-B-AUD-JUN')$$, 'the AU financial year includes 2031-06-30 and excludes 2031-07-01');
select results_eq($$select implied_rate from public.report_aud_expenditure('2031-06-01', '2031-06-30') where confirmation_no = 'PC-R-1'$$,
  $$values ('72.72727273')$$, 'the implied rate is amount sent per AUD debited');
select is(public.au_fy_end('2027-07-01')::text, '2028-06-30', 'au_fy_end rolls over on 1 July');

-- Retention.
select tests.clear_authentication();
select throws_ok($$update public.retention_policies set years = 3 where record_type = 'invoices'$$, '23514', null, 'invoices cannot be retained for 3 years');
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select ok((select count(*) from public.retention_flags where record_id = :'i1') = 0, 'a 2031 invoice is not yet flagged');
select tests.clear_authentication();
select pg_temp.inv(:'a', :'agr_a', '2019-06-01', 'BDT', 10, 'R-OLD') as old \gset
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select is((select count(*)::int from public.retention_flags where record_id = :'old'), 1, 'an invoice past its retention period is flagged');
select tests.clear_authentication();
update public.retention_policies set legal_hold = true where record_type = 'invoices';
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select is((select count(*)::int from public.retention_flags where record_id = :'old'), 0, 'a legal hold removes it from the flags');
select tests.clear_authentication();

select * from finish();
rollback;

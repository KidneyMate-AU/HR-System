begin;
select plan(4);

select tests.create_user('p5rc@t.test', 'employee', 'active', 'P5RC') as c \gset
select tests.create_user('p5radm@t.test', 'admin', 'active', 'P5RAdmin') as adm \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
insert into public.employees (id, employee_code, job_title, department_id, start_date, engagement_type, legal_name)
select :'c'::uuid, 'TSTR001', 'Dev', dp.id, '2025-01-01', 'contractor', 'Legal C' from public.departments dp where lower(dp.name) = 'development';
update public.org_settings set legal_name = 'KidneyMate Pty Ltd', company_address = '1 Test St', registered_country = 'AU',
  signatory_name = 'Signer', invoice_request_opens_days_before = 0;

-- Only an NDA is accepted: that must not unlock invoicing.
create function pg_temp.nda(p_emp uuid, p_adm uuid) returns void language plpgsql as $$
declare d uuid := gen_random_uuid(); dv uuid := gen_random_uuid(); o uuid := gen_random_uuid(); v uuid := gen_random_uuid();
begin
  insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by) values (d, p_emp, 'contractor_agreement', 'NDA', true, p_adm);
  insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
  values (dv, d, 1, 'i/' || d || '/v1.pdf', 'application/pdf', 2000, p_adm);
  insert into public.offer_letters (id, employee_id, status, created_by, agreement_type, title) values (o, p_emp, 'draft', p_adm, 'nda', 'NDA');
  insert into public.offer_letter_versions (id, offer_id, version_no, body_md, document_version_id, issued_by, checksum) values (v, o, 1, '# NDA', dv, p_adm, 'abcdef0123456789');
  update public.offer_letters set status = 'issued', current_version_id = v where id = o;
  perform set_config('app.offer_response', o::text, true);
  update public.offer_letters set status = 'accepted', responded_version_id = v, responded_at = now() where id = o;
  perform set_config('app.offer_response', '', true);
end $$;
select pg_temp.nda(:'c', :'adm');
select tests.authenticate_as(:'c'::uuid);
select throws_ok($q$select public.prepare_invoice('2026-10-01', '2026-10-31', 'standard', '[]', gen_random_uuid())$q$, '55000',
  'You need an accepted service agreement before requesting payment.', 'an accepted NDA does not unlock invoicing');

-- Contractors lose the admin-only register columns.
select tests.clear_authentication();
insert into public.compliance_items (employee_id, item, notes) values (:'c', 'confidentiality', 'internal');
insert into public.access_grants (employee_id, system, notes) values (:'c', 'github', 'internal');
select tests.authenticate_as(:'c'::uuid);
select throws_ok($q$select notes from public.compliance_items$q$, '42501', null, 'compliance notes are hidden from the contractor');
select throws_ok($q$select justification from public.access_grants$q$, '42501', null, 'access justification is hidden from the contractor');
select tests.clear_authentication();
select throws_ok($q$update public.org_settings set invoice_number_pattern = 'KM-{YYYY}-{MM}-{seq:3}'$q$, '23514', null, 'a number pattern without the contractor code is refused');

select * from finish();
rollback;

begin;
select plan(6);

select tests.create_user('p5dv@t.test', 'employee', 'active', 'P5DV') as a \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date, engagement_type)
select :'a', 'TST8001', 'Dev', d.id, '2026-01-01', 'contractor' from public.departments d where lower(d.name) = 'development';
insert into public.employee_documents (id, employee_id, type, title, created_by) values
  ('00000000-0000-4000-d000-00000000e001', :'a', 'signed_agreement', 'Agreement', :'a'),
  ('00000000-0000-4000-d000-00000000e002', :'a', 'identification', 'Passport', :'a');
insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by) values
  ('00000000-0000-4000-d000-0000000000e1', '00000000-0000-4000-d000-00000000e001', 1, 'r/e1.pdf', 'application/pdf', 100, :'a'),
  ('00000000-0000-4000-d000-0000000000e2', '00000000-0000-4000-d000-00000000e002', 1, 'r/e2.pdf', 'application/pdf', 100, :'a');

select lives_ok($$insert into public.drive_sync_jobs (document_version_id, destination) values ('00000000-0000-4000-d000-0000000000e1', 'agreements')$$, 'an agreement version can be queued');
select throws_ok($$insert into public.drive_sync_jobs (document_version_id, destination) values ('00000000-0000-4000-d000-0000000000e1', 'invoices')$$, '23505', null, 'a version cannot be queued twice');
select throws_ok($$insert into public.drive_sync_jobs (document_version_id, destination) values ('00000000-0000-4000-d000-0000000000e2', 'identity')$$, '23514', null, 'there is no identity destination');
select throws_ok($$insert into public.drive_sync_jobs (document_version_id, destination) values ('00000000-0000-4000-d000-0000000000e2', 'agreements')$$, '23514', null, 'an identification document is never queued');
select throws_ok($$insert into public.drive_sync_jobs (document_version_id) values ('00000000-0000-4000-d000-0000000000e1')$$, '23514', null, 'a destination is required');
select throws_ok($$insert into public.drive_sync_jobs (document_version_id, work_update_id, destination) values (gen_random_uuid(), gen_random_uuid(), 'agreements')$$, '23514', null, 'exactly one of work update and document version');

select * from finish();
rollback;

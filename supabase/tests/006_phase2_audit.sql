begin;
select plan(12);

select tests.create_user('p2ua@t.test', 'employee', 'active', 'AuditAlpha') as a \gset
select tests.create_user('p2uadm@t.test', 'admin', 'active', 'AuditBoss') as adm \gset
select tests.create_user('p2uarc@t.test', 'employee', 'archived', 'AuditArchived') as arc \gset

insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select v.id, v.code, 'Dev', d.id, '2026-01-01'
  from (values (:'a'::uuid, 'TST301')) v (id, code)
 cross join (select id from public.departments where lower(name) = 'development') d;
reset role;

-- ---------------------------------------------------------------------------
-- 1. Audit actor falls back to the row's author when nobody is signed in
-- ---------------------------------------------------------------------------
set local role service_role;
insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by)
values ('00000000-0000-4000-b000-00000000e0a1', :'a', 'nda', 'NDA', true, :'adm');
insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
values ('00000000-0000-4000-b000-0000000000b1', '00000000-0000-4000-b000-00000000e0a1', 1, 'u/a/nda/v1.pdf', 'application/pdf', 2000, :'adm'),
       ('00000000-0000-4000-b000-0000000000b2', '00000000-0000-4000-b000-00000000e0a1', 2, 'u/a/nda/v2.pdf', 'application/pdf', 2000, :'adm');
update public.employee_documents set current_version_id = '00000000-0000-4000-b000-0000000000b1'
 where id = '00000000-0000-4000-b000-00000000e0a1';
reset role;

select is(
  (select actor_id from public.audit_log where entity_type = 'employee_documents'
      and entity_id = '00000000-0000-4000-b000-00000000e0a1' and action = 'INSERT'),
  :'adm'::uuid, 'a service-role insert is attributed to created_by');
select is(
  (select actor_id from public.audit_log where entity_type = 'employee_document_versions'
      and entity_id = '00000000-0000-4000-b000-0000000000b2' and action = 'INSERT'),
  :'adm'::uuid, 'a service-role version insert is attributed to uploaded_by');
select is(
  (select actor_id from public.audit_log where entity_type = 'employee_documents'
      and entity_id = '00000000-0000-4000-b000-00000000e0a1' and action = 'UPDATE'),
  null, 'a service-role update with no updated_by stays unattributed');

select tests.authenticate_as(:'adm'::uuid, 'aal2');
update public.employee_documents set title = 'NDA v2' where id = '00000000-0000-4000-b000-00000000e0a1';
select tests.clear_authentication();
select is(
  (select actor_id from public.audit_log where entity_type = 'employee_documents'
      and entity_id = '00000000-0000-4000-b000-00000000e0a1' and action = 'UPDATE'
      and changes -> 'new' ->> 'title' = 'NDA v2'),
  :'adm'::uuid, 'a signed-in change is attributed to auth.uid()');

-- ---------------------------------------------------------------------------
-- 2. Token issue is audited, without the hash
-- ---------------------------------------------------------------------------
set local role service_role;
insert into public.auth_tokens (user_id, kind, token_hash, expires_at, created_by)
values (:'a', 'password_reset', 'f00dfeedf00dfeedf00dfeedf00dfeedf00dfeedf00dfeedf00dfeedf00dfeed', now() + interval '1 hour', :'adm');
reset role;
select is(
  (select count(*) from public.audit_log where action = 'token_issued' and entity_type = 'auth_tokens'
      and entity_id = :'a' and actor_id = :'adm'::uuid and changes = '{"kind": "password_reset"}'::jsonb),
  1::bigint, 'issuing a token writes a token_issued row for the user, by the issuer');
select is(
  (select count(*) from public.audit_log where changes::text like '%f00dfeed%'),
  0::bigint, 'the token hash is never logged');

-- ---------------------------------------------------------------------------
-- 3. Archived is final
-- ---------------------------------------------------------------------------
select throws_ok($$update public.app_users set status = 'active' where username = 'AuditArchived'$$,
  'P0001', 'Archived accounts can''t be restored.', 'an archived account cannot become active');
select throws_ok($$update public.app_users set status = 'suspended' where username = 'AuditArchived'$$,
  'P0001', 'Archived accounts can''t be restored.', 'an archived account cannot become suspended');
select lives_ok($$update public.app_users set full_name = 'Audit Archived' where username = 'AuditArchived'$$,
  'other changes to an archived account still work');
select lives_ok($$update public.app_users set status = 'archived' where username = 'AuditArchived'$$,
  'archived to archived is allowed');

-- ---------------------------------------------------------------------------
-- 4. Employees see versions only up to the current one
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'a'::uuid);
select is((select count(*) from public.employee_document_versions
            where document_id = '00000000-0000-4000-b000-00000000e0a1'), 1::bigint,
  'a version uploaded ahead of the current one is hidden from the employee');
select tests.clear_authentication();

update public.employee_documents set current_version_id = '00000000-0000-4000-b000-0000000000b2'
 where id = '00000000-0000-4000-b000-00000000e0a1';
select tests.authenticate_as(:'a'::uuid);
select is((select count(*) from public.employee_document_versions
            where document_id = '00000000-0000-4000-b000-00000000e0a1'), 2::bigint,
  'once the pointer moves the employee sees the new version too');
select tests.clear_authentication();

select * from finish();
rollback;

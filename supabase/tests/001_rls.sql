begin;
select plan(20);

-- Fixtures (as postgres)
select tests.create_user('a@t.test', 'employee', 'active', 'TestAlpha') as a \gset
select tests.create_user('b@t.test', 'employee', 'active', 'TestBeta') as b \gset
select tests.create_user('s@t.test', 'employee', 'suspended', 'Suspended') as s \gset
select tests.create_user('adm@t.test', 'admin', 'active', 'Boss') as adm \gset

insert into public.departments (name) values ('Development') on conflict do nothing;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select :'a', 'TST001', 'Dev', id, '2026-01-01' from public.departments where lower(name) = 'development';
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select :'b', 'TST002', 'Dev', id, '2026-01-01' from public.departments where lower(name) = 'development';
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select :'s', 'TST003', 'Dev', id, '2026-01-01' from public.departments where lower(name) = 'development';

-- Employee A
select tests.authenticate_as(:'a'::uuid);
select is((select count(*) from public.employees), 1::bigint, 'employee sees only own employees row');
select is((select count(*) from public.app_users where id = :'b'::uuid), 0::bigint, 'employee cannot see another app_users row');
with u as (update public.departments set name = 'x' returning 1)
select is((select count(*) from u), 0::bigint, 'employee update on departments affects 0 rows');
select throws_ok($$insert into public.departments (name) values ('Nope')$$, '42501', null, 'employee cannot insert departments');
select is((select count(*) from public.audit_log), 0::bigint, 'employee sees no audit_log rows');
select ok(not public.is_admin(), 'employee is not admin');

-- Admin aal1
select tests.authenticate_as(:'adm'::uuid, 'aal1');
select is((select count(*) from public.employees where employee_code like 'TST%'), 0::bigint, 'admin at aal1 sees no employees');
select ok(not public.is_admin(), 'is_admin false at aal1');

-- Admin aal2
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select ok(public.is_admin(), 'is_admin true at aal2');
select is((select count(*) from public.employees where employee_code like 'TST%'), 3::bigint, 'admin at aal2 sees all employees');
select throws_ok($$delete from public.audit_log$$, '42501', null, 'admin cannot delete audit_log');
select throws_ok($$update public.org_settings set brand_accent = 'red;}body{display:none'$$, '23514', null, 'brand_accent check enforced');
select throws_ok($$insert into public.departments (name) values ('development')$$, '23505', null, 'department names unique case-insensitively');

update public.departments set name = 'Development Renamed' where lower(name) = 'development';
select tests.clear_authentication();
select is(
  (select count(*) from public.audit_log
    where entity_type = 'departments' and actor_id = :'adm'::uuid
      and changes->'new'->>'name' = 'Development Renamed'),
  1::bigint, 'department update is audited with actor and new name');

-- Suspended user sees nothing
select tests.authenticate_as(:'s'::uuid);
select is((select count(*) from public.org_settings), 0::bigint, 'suspended: no org_settings');
select is((select count(*) from public.employees), 0::bigint, 'suspended: no employees');
select is((select count(*) from public.app_users), 0::bigint, 'suspended: no app_users');
select tests.clear_authentication();

-- anon
set local role anon;
select throws_ok($$select * from public.org_settings$$, '42501', null, 'anon denied on org_settings');
reset role;

-- auth_email_for_username
set local role service_role;
select is((select email from public.auth_email_for_username(' testalpha ')), 'a@t.test', 'service_role resolves username to email');
reset role;
select tests.authenticate_as(:'a'::uuid);
select throws_ok($$select * from public.auth_email_for_username('testalpha')$$, '42501', null, 'authenticated cannot call auth_email_for_username');

select * from finish();
rollback;

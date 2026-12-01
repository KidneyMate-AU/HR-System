begin;
select plan(23);

select tests.create_user('p5a@t.test', 'employee', 'active', 'P5A') as a \gset
select tests.create_user('p5b@t.test', 'employee', 'active', 'P5B') as b \gset
select tests.create_user('p5adm@t.test', 'admin', 'active', 'P5Admin') as adm \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date, engagement_type)
select u, c, 'Dev', d.id, '2026-01-01', 'contractor'
  from public.departments d, (values (:'a'::uuid, 'TST5001'), (:'b'::uuid, 'TST5002')) v(u, c)
 where lower(d.name) = 'development';
insert into public.bank_details (employee_id, ciphertext, last4, approved_by, approved_at)
values (:'b', 'CIPHER-B', '9999', :'adm', now());
insert into public.bank_detail_changes (employee_id, ciphertext, last4, requested_by)
values (:'a', 'CIPHER-A1', '1111', :'a');
reset role;

-- Contractors cannot read the ciphertext tables.
select tests.authenticate_as(:'a'::uuid);
select throws_ok($q$select * from public.bank_details$q$, '42501', null, 'bank_details is not selectable');
select throws_ok($q$select * from public.bank_detail_changes$q$, '42501', null, 'bank_detail_changes is not selectable');
select is((select last4 from public.my_bank_details()), null, 'my_bank_details has no approved value for A yet');
select is((select pending_last4 from public.my_bank_details()), '1111', 'but shows A''s own pending last4');
select tests.clear_authentication();
select tests.authenticate_as(:'b'::uuid);
select is((select last4 from public.my_bank_details()), '9999', 'my_bank_details returns only the caller''s last4');
select tests.clear_authentication();

-- One pending change per employee.
set local role service_role;
select throws_ok(format($q$insert into public.bank_detail_changes (employee_id, ciphertext, last4, requested_by) values (%L, 'X', '2222', %L)$q$, :'a', :'a'),
  '23505', null, 'a second pending change is refused');
reset role;

-- Deciding is admin-only.
select id as chg from public.bank_detail_changes where employee_id = :'a' \gset
select tests.authenticate_as(:'a'::uuid, 'aal2');
select throws_ok(format($q$select public.decide_bank_change(%L, true, null)$q$, :'chg'), '42501', null, 'a non-admin cannot decide');
select tests.clear_authentication();
select tests.authenticate_as(:'adm'::uuid, 'aal1');
select throws_ok(format($q$select public.decide_bank_change(%L, true, null)$q$, :'chg'), '42501', null, 'an admin without aal2 cannot decide');
select tests.clear_authentication();

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select is((select pending_id from public.bank_details_masked(:'a'::uuid)), :'chg'::uuid, 'admin sees the pending change id');
select public.decide_bank_change(:'chg'::uuid, true, 'ok');
select is((select last4 from public.bank_details_masked(:'a'::uuid)), '1111', 'approving publishes the change');
select tests.clear_authentication();
select is((select ciphertext from public.bank_details where employee_id = :'a'), 'CIPHER-A1', 'approving copies the ciphertext into bank_details');
select is((select status::text from public.bank_detail_changes where id = :'chg'), 'approved', 'the change is marked approved');

-- Review guards: self-approval, null, already decided, contractor masked read, reject path.
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok(format($q$select public.decide_bank_change(%L, null, null)$q$, :'chg'), '22004', null, 'a null decision is refused');
select throws_ok(format($q$select public.decide_bank_change(%L, true, null)$q$, :'chg'), '55000', null, 'an already-decided change raises 55000');
select tests.clear_authentication();
set local role service_role;
insert into public.bank_detail_changes (employee_id, ciphertext, last4, requested_by)
values (:'b', 'CIPHER-B2', '2222', :'adm');
reset role;
select id as selfchg from public.bank_detail_changes where employee_id = :'b' and status = 'pending' \gset
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok(format($q$select public.decide_bank_change(%L, true, null)$q$, :'selfchg'), '42501', null, 'an admin cannot decide their own request');
select tests.clear_authentication();
update public.bank_detail_changes set requested_by = :'b' where id = :'selfchg';
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select public.decide_bank_change(:'selfchg'::uuid, false, 'no');
select tests.clear_authentication();
select is((select status from public.bank_detail_changes where id = :'selfchg'), 'rejected', 'reject sets status rejected');
select is((select ciphertext from public.bank_details where employee_id = :'b'), 'CIPHER-B', 'and leaves bank_details unchanged');
select tests.authenticate_as(:'a'::uuid, 'aal2');
select throws_ok(format($q$select * from public.bank_details_masked(%L)$q$, :'a'), '42501', null, 'a contractor cannot call bank_details_masked');
select tests.clear_authentication();
set local role service_role;
insert into public.bank_detail_changes (employee_id, ciphertext, last4, requested_by)
values (:'b', 'CIPHER-B3', '3333', :'b');
reset role;
update public.app_users set status = 'suspended' where id = :'b';
select id as susp from public.bank_detail_changes where employee_id = :'b' and status = 'pending' \gset
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok(format($q$select public.decide_bank_change(%L, true, null)$q$, :'susp'), '55000', null, 'approving for a non-active contractor raises 55000');
select tests.clear_authentication();

-- Audit rows never carry ciphertext.
select is((select count(*)::int from public.audit_log
            where entity_type in ('bank_details', 'bank_detail_changes')
              and (changes::text like '%ciphertext%' or changes::text like '%CIPHER%')), 0, 'audit rows have no ciphertext');
select cmp_ok((select count(*)::int from public.audit_log where entity_type in ('bank_details', 'bank_detail_changes')), '>=', 3,
  'but both tables are audited');

-- Legal entity blockers.
update public.org_settings set legal_name = null, company_address = null, registered_country = null, signatory_name = null;
select is(cardinality(public.entity_issue_blockers()), 4, 'the empty seed has four blockers');
update public.org_settings set legal_name = 'KidneyMate Pty Ltd', company_address = '1 Main St', registered_country = 'AU', signatory_name = 'A Person';
select is(public.entity_issue_blockers(), '{}'::text[], 'filled settings have none');

select * from finish();
rollback;

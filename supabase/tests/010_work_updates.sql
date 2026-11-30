begin;
select plan(10);

select tests.create_user('p4wa@t.test', 'employee', 'active', 'WuAlpha') as a \gset
select tests.create_user('p4wb@t.test', 'employee', 'active', 'WuBeta') as b \gset
select tests.create_user('p4wadm@t.test', 'admin', 'active', 'WuBoss') as adm \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select v.id, v.code, 'Dev', d.id, '2026-01-01'
  from (values (:'a'::uuid, 'WU101'), (:'b'::uuid, 'WU102')) v (id, code)
 cross join (select id from public.departments where lower(name) = 'development') d;
reset role;

select tests.authenticate_as(:'a');
select public.save_work_update(current_date, 'did things', '[]', '{}', false);
select public.save_work_update(current_date, 'did more things', '[]', '{}', true);
select tests.clear_authentication();
select is((select count(*)::int from public.work_updates), 1, 'double save leaves one row');
select is((select count(*)::int from public.work_update_revisions), 2, 'double save writes two revisions');
select is((select count(*)::int from public.drive_sync_jobs), 1, 'double save leaves one sync job');
select is((select status::text from public.work_updates), 'submitted', 'non-empty summary with submit is submitted');

select tests.authenticate_as(:'a');
select public.save_work_update(current_date, '', '[]', '{}', true);
select tests.clear_authentication();
select is((select status::text from public.work_updates), 'pending', 'emptying the update returns it to pending');

select tests.authenticate_as(:'b');
select is((select count(*)::int from public.work_updates), 0, 'B cannot select A''s update');
select throws_ok($$select public.save_work_update(current_date - 5, 'x', '[]', '{}', true)$$,
  '22023', null, 'a date 5 days ago with no shift is refused');
select tests.clear_authentication();

select tests.authenticate_as(:'a');
select public.save_work_update(current_date, 'again', '[]', '{}', true);
select tests.clear_authentication();
select tests.authenticate_as(:'adm', 'aal2');
select public.review_work_update((select id from public.work_updates), 'reviewed', 'ok');
select is((select count(*)::int from public.work_updates), 1, 'admin can select updates');
select tests.clear_authentication();
select tests.authenticate_as(:'a');
select throws_ok($$select public.save_work_update(current_date, 'late edit', '[]', '{}', true)$$,
  '42501', null, 'a reviewed update cannot be changed');
select throws_ok($$update public.work_updates set status = 'reviewed'$$, '42501', null, 'no direct updates');
select tests.clear_authentication();

select * from finish();
rollback;

begin;
select plan(10);

select tests.create_user('p3a@t.test', 'employee', 'active', 'AvailA') as a \gset
select tests.create_user('p3b@t.test', 'employee', 'active', 'AvailB') as b \gset
select tests.create_user('p3adm@t.test', 'admin', 'active', 'AvailAdmin') as adm \gset

insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select v.id, v.code, 'Dev', d.id, '2026-01-01'
  from (values (:'a'::uuid, 'TST401'), (:'b'::uuid, 'TST402')) v (id, code)
 cross join (select id from public.departments where lower(name) = 'development') d;
reset role;

-- A submits and sees only their own
select tests.authenticate_as(:'a'::uuid, 'aal1');
select public.submit_availability('2026-12-07', '2026-12-20', 'Australia/Melbourne',
  '[{"work_date":"2026-12-08","starts_at":"2026-12-07T22:00:00Z","ends_at":"2026-12-08T06:00:00Z"},
    {"work_date":"2026-12-09","unavailable":true}]', null) as v1 \gset
select tests.clear_authentication();
select tests.authenticate_as(:'b'::uuid, 'aal1');
select public.submit_availability('2026-12-07', '2026-12-20', 'Asia/Dhaka',
  '[{"work_date":"2026-12-08","starts_at":"2026-12-08T03:00:00Z","ends_at":"2026-12-08T11:00:00Z"}]', null);
select tests.clear_authentication();

select tests.authenticate_as(:'a'::uuid, 'aal1');
select is((select count(*)::int from public.availability_submissions), 1, 'A sees only their own submission');
select is((select count(*)::int from public.availability_windows), 2, 'A sees only their own windows');

select throws_ok($q$select public.submit_availability('2026-12-07', '2026-12-20', 'Asia/Dhaka',
  '[{"work_date":"2026-12-08","starts_at":"2026-12-08T03:00:00Z","ends_at":"2026-12-08T09:00:00Z"},
    {"work_date":"2026-12-08","starts_at":"2026-12-08T08:00:00Z","ends_at":"2026-12-08T11:00:00Z"}]', null)$q$,
  '22023', null, 'overlapping windows on one date are refused');
select throws_ok($q$select public.submit_availability('2026-12-07', '2026-12-21', 'Asia/Dhaka', '[]', null)$q$,
  '23514', null, 'a 15-day period is refused');
select throws_ok($q$insert into public.availability_submissions (employee_id, period_start, period_end, entry_tz)
  values (auth.uid(), '2026-12-07', '2026-12-08', 'Asia/Dhaka')$q$,
  '42501', null, 'no direct insert');

-- v2 pending covering the same date
select public.submit_availability('2026-12-07', '2026-12-20', 'Asia/Dhaka',
  '[{"work_date":"2026-12-08","starts_at":"2026-12-08T04:00:00Z","ends_at":"2026-12-08T08:00:00Z"}]', null) as v2 \gset
select tests.clear_authentication();

-- aal1 admin is refused, aal2 approves v1
select tests.authenticate_as(:'adm'::uuid, 'aal1');
select throws_ok(format('select public.review_availability(%L, ''approved'', null)', :'v1'),
  '42501', null, 'approve at aal1 is refused');
select tests.clear_authentication();
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok(format('select public.review_availability(%L, ''rejected'', null)', :'v2'),
  '22023', null, 'reject needs a reason');
select lives_ok(format('select public.review_availability(%L, ''approved'', null)', :'v1'), 'approve at aal2 works');
select tests.clear_authentication();

select is((select starts_at from public.effective_availability
            where employee_id = :'a' and work_date = '2026-12-08'),
  '2026-12-07T22:00:00Z'::timestamptz, 'pending v2 does not replace approved v1');

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select public.review_availability(:'v2', 'approved', null);
select tests.clear_authentication();
select is((select starts_at from public.effective_availability
            where employee_id = :'a' and work_date = '2026-12-08'),
  '2026-12-08T04:00:00Z'::timestamptz, 'approved v2 replaces v1');

select * from finish();
rollback;

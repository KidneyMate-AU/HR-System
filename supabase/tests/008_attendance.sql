begin;
select plan(32);

select tests.create_user('p3t5a@t.test', 'employee', 'active', 'AttA') as a \gset
select tests.create_user('p3t5b@t.test', 'employee', 'active', 'AttB') as b \gset
select tests.create_user('p3t5c@t.test', 'employee', 'active', 'AttC') as c \gset
select tests.create_user('p3t5d@t.test', 'employee', 'active', 'AttD') as d \gset
select tests.create_user('p3t5adm@t.test', 'admin', 'active', 'AttAdmin') as adm \gset

update public.org_settings set reporting_tz = 'Asia/Dhaka', attendance_rules = '{}';
insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select v.id, v.code, 'Dev', d.id, '2026-01-01'
  from (values (:'a'::uuid, 'TST501'), (:'b'::uuid, 'TST502'), (:'c'::uuid, 'TST503'), (:'d'::uuid, 'TST504')) v (id, code)
 cross join (select id from public.departments where lower(name) = 'development') d;
reset role;
select (now() at time zone 'Asia/Dhaka')::date as today \gset

-- ---------------------------------------------------------------------------
-- Idempotent clock on
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'a'::uuid);
select public.attendance_punch('clock_on', 'a-k1') as r1 \gset
select public.attendance_punch('clock_on', 'a-k1') as r2 \gset
select is(:'r2'::jsonb, :'r1'::jsonb, 'same key returns the stored result');
select is((select count(*)::int from public.shifts), 1, 'same key twice makes one shift');
select is(:'r1'::jsonb ->> 'state', 'working', 'clock on -> working');
select is(:'r1'::jsonb ->> 'explanationRequired', null, 'no availability -> no explanation required');
select throws_ok($q$select public.attendance_punch('clock_on', 'a-k2')$q$, '55000', null,
  'a second clock on with a new key is refused');
select throws_ok($q$select public.attendance_punch('start_break', 'a-k1')$q$, '22023', null,
  'a key reused for another action is refused');
select is((select needs_evaluation from public.attendance_days where work_date = :'today'), true,
  'the day is marked for evaluation');
select tests.clear_authentication();

-- One transaction has one now(), so back-date the shift and break as postgres between punches.
update public.shifts set clock_on_at = now() - interval '3 hours' where employee_id = :'a';

-- ---------------------------------------------------------------------------
-- Break, then clock off
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'a'::uuid);
select is(public.attendance_punch('start_break', 'a-k3') ->> 'state', 'on_break', 'start break -> on_break');
select throws_ok($q$select public.attendance_punch('start_break', 'a-k4')$q$, '55000', null, 'a second break is refused');
select tests.clear_authentication();
update public.breaks set start_at = now() - interval '1 hour' where shift_id in (select id from public.shifts where employee_id = :'a');
select tests.authenticate_as(:'a'::uuid);
select is(public.attendance_punch('end_break', 'a-k5') ->> 'state', 'working', 'end break -> working');
select is(public.attendance_punch('clock_off', 'a-k6') ->> 'state', 'off', 'clock off -> off');
select is((select count(*)::int from public.shifts where clock_off_at is not null and original_clock_off_at = clock_off_at),
  1, 'the shift is closed and its original clock-off recorded');
select throws_ok($q$update public.shifts set clock_on_at = now()$q$, '42501', null, 'employee direct update is denied');
select tests.clear_authentication();

-- ---------------------------------------------------------------------------
-- Clock off while on a break
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'b'::uuid);
select public.attendance_punch('clock_on', 'b-k1');
select tests.clear_authentication();
update public.shifts set clock_on_at = now() - interval '3 hours' where employee_id = :'b';
select tests.authenticate_as(:'b'::uuid);
select public.attendance_punch('start_break', 'b-k2');
select tests.clear_authentication();
update public.breaks b set start_at = now() - interval '1 hour' from public.shifts s where s.id = b.shift_id and s.employee_id = :'b';
select tests.authenticate_as(:'b'::uuid);
select throws_ok($q$select public.attendance_punch('clock_off', 'b-k3')$q$, '55000', null,
  'clock off on a break without the flag is refused');
select is(public.attendance_punch('clock_off', 'b-k4', true) ->> 'state', 'off', 'clock off with the flag works');
select is((select b.end_at = s.clock_off_at from public.breaks b join public.shifts s on s.id = b.shift_id), true,
  'break and shift close with the same timestamp');
select tests.clear_authentication();

-- ---------------------------------------------------------------------------
-- Explanation outside availability
-- ---------------------------------------------------------------------------
insert into public.availability_submissions (id, employee_id, period_start, period_end, entry_tz, status, reviewed_at)
values ('00000000-0000-0000-0000-0000000005c1', :'c', :'today', :'today', 'Asia/Dhaka', 'approved', now());
insert into public.availability_windows (submission_id, work_date, starts_at, ends_at)
values ('00000000-0000-0000-0000-0000000005c1', :'today', now() + interval '5 hours', now() + interval '6 hours');
select tests.authenticate_as(:'c'::uuid);
select public.attendance_punch('clock_on', 'c-k1') as rc \gset
select is(:'rc'::jsonb ->> 'explanationRequired', 'clock_on', 'clock on 5 h early needs an explanation');
select is((select explanation_outstanding from public.shifts), true, 'the explanation is outstanding');
select lives_ok(format('select public.attendance_explain(%L, ''clock_on'', ''Started early for a release'')', :'rc'::jsonb ->> 'shiftId'),
  'own explanation is accepted');
select is((select explanation_outstanding from public.shifts), false, 'explaining clears the flag');
select tests.clear_authentication();
select tests.authenticate_as(:'b'::uuid);
select throws_ok(format('select public.attendance_explain(%L, ''clock_on'', ''not mine'')', :'rc'::jsonb ->> 'shiftId'),
  'P0002', null, 'explaining another person''s shift is refused');
select tests.clear_authentication();

-- ---------------------------------------------------------------------------
-- Corrections, overnight work date, overlaps, originals
-- ---------------------------------------------------------------------------
select id as cshift, original_clock_on_at as corig from public.shifts where employee_id = :'c' \gset
select tests.authenticate_as(:'c'::uuid);
select throws_ok(format('select public.attendance_correct(%L, ''clock_on_at'', now(), ''because reasons'')', :'cshift'),
  '42501', null, 'an employee cannot correct');
select tests.clear_authentication();
select tests.authenticate_as(:'adm'::uuid, 'aal2');
-- 22:00 to 06:00 Dhaka
select public.attendance_correct(:'cshift', 'clock_on_at', '2026-11-01T16:00:00Z', 'Forgot to clock on');
select public.attendance_correct(:'cshift', 'clock_off_at', '2026-11-02T00:00:00Z', 'Forgot to clock off');
select tests.clear_authentication();
select is((select work_date from public.shifts where id = :'cshift'), '2026-11-01'::date, 'overnight shift belongs to its start date');
select is((select original_clock_on_at from public.shifts where id = :'cshift'), :'corig'::timestamptz, 'correction keeps the original clock-on');
select is((select count(*)::int from public.attendance_corrections where shift_id = :'cshift'), 2, 'each correction writes a row');
select throws_ok(format($q$insert into public.shifts (employee_id, work_date, clock_on_at)
  values (%L, '2026-11-01', '2026-11-01T23:00:00Z')$q$, :'c'), '23P01', null, 'an overlapping shift is refused');
select throws_ok(format('update public.shifts set original_clock_on_at = now() - interval ''1 day'' where id = %L', :'cshift'),
  '55000', null, 'originals are immutable');

-- ---------------------------------------------------------------------------
-- Suspended person with an open shift
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'d'::uuid);
select public.attendance_punch('clock_on', 'd-k1');
select tests.clear_authentication();
update public.app_users set status = 'suspended' where id = :'d';
select tests.authenticate_as(:'d'::uuid);
select throws_ok($q$select public.attendance_punch('clock_off', 'd-k2')$q$, '42501', null, 'a suspended person cannot punch');
select tests.clear_authentication();
select is((select count(*)::int from public.shifts where employee_id = :'d' and clock_off_at is null), 1,
  'the open shift stays open');

-- ---------------------------------------------------------------------------
-- Availability: work date check, single decision, review marks days
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'a'::uuid);
select throws_ok($q$select public.submit_availability('2026-12-07', '2026-12-20', 'Asia/Dhaka',
  '[{"work_date":"2026-12-08","starts_at":"2026-12-08T20:00:00Z","ends_at":"2026-12-08T22:00:00Z"}]', null)$q$,
  '22023', null, 'a window whose work date is not its start date in the reporting zone is refused');
select public.submit_availability(:'today', :'today', 'Asia/Dhaka',
  format('[{"work_date":"%s","starts_at":"%s","ends_at":"%s"}]', :'today',
    (:'today'::date + time '09:00') at time zone 'Asia/Dhaka', (:'today'::date + time '17:00') at time zone 'Asia/Dhaka')::jsonb,
  null) as asub \gset
select tests.clear_authentication();
update public.attendance_days set needs_evaluation = false where employee_id = :'a';
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select public.review_availability(:'asub', 'approved', null);
select throws_ok(format('select public.review_availability(%L, ''rejected'', ''too late'')', :'asub'),
  'P0001', 'This submission has already been decided.', 're-reviewing a decided submission is refused');
select tests.clear_authentication();
select is((select needs_evaluation from public.attendance_days where employee_id = :'a' and work_date = :'today'), true,
  'approving availability marks the day for evaluation');

select * from finish();
rollback;

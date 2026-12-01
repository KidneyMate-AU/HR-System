begin;
select plan(10);

select tests.create_user('p3t7a@t.test', 'employee', 'active', 'JobA') as a \gset
select tests.create_user('p3t7adm@t.test', 'admin', 'active', 'JobAdmin') as adm \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select :'a'::uuid, 'TST701', 'Dev', d.id, '2026-01-01' from public.departments d where lower(d.name) = 'development';
insert into public.shifts (employee_id, work_date, clock_on_at, clock_off_at, original_clock_on_at)
values (:'a', '2026-11-02', '2026-11-02T03:00:00Z', '2026-11-02T11:00:00Z', '2026-11-02T03:00:00Z');
reset role;
select id as sh from public.shifts where employee_id = :'a' \gset
insert into public.breaks (shift_id, start_at, end_at, original_start_at, original_end_at)
values (:'sh', '2026-11-02T06:00:00Z', '2026-11-02T06:30:00Z', '2026-11-02T06:00:00Z', '2026-11-02T06:30:00Z');
select id as br from public.breaks where shift_id = :'sh' \gset

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok(format($q$select public.attendance_correct(%L, 'clock_off_at', now() + interval '1 hour', 'Left later than logged')$q$, :'sh'),
  '22023', 'Corrections can''t be in the future.', 'a future clock correction is refused');
select throws_ok(format($q$select public.attendance_correct_break(%L, 'end_at', now() + interval '1 hour', 'Break ended later')$q$, :'br'),
  '22023', 'Corrections can''t be in the future.', 'a future break correction is refused');
select throws_ok(format($q$select public.attendance_correct(%L, 'clock_on_at', '2026-11-02T02:30:00Z', 'abcd')$q$, :'sh'),
  '22023', 'Give a reason (5–500 characters).', 'a short reason is refused');
select throws_ok(format($q$select public.attendance_correct_break(%L, 'end_at', '2026-11-02T06:40:00Z', %L)$q$, :'br', repeat('x', 501)),
  '22023', 'Give a reason (5–500 characters).', 'a long break reason is refused');
select public.attendance_correct(:'sh', 'clock_on_at', '2026-11-02T02:30:00Z', 'Arrived earlier than logged');
select tests.clear_authentication();
select is((select source from public.shifts where id = :'sh'), 'correction', 'a corrected shift has source correction');
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select public.attendance_correct_break(:'br', 'end_at', '2026-11-02T06:40:00Z', 'Break ran longer');
select tests.clear_authentication();
select is((select count(*)::int from public.attendance_corrections where shift_id = :'sh'), 2, 'both corrections were recorded');
select is((select source from public.shifts where id = :'sh'), 'correction', 'a break correction keeps the shift marked as corrected');

set local role service_role;
select public.record_attendance_evaluation(:'a'::uuid, '2026-11-03', 'pending_review', 480, 450, 30, '[]'::jsonb, null, null);
reset role;
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select public.request_attendance_correction(:'a'::uuid, '2026-11-03', 'Please add your break');
select tests.clear_authentication();
select is((select status::text from public.attendance_days where employee_id = :'a' and work_date = '2026-11-03'), 'correction_requested', 'a requested correction sets the day status');
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select public.approve_attendance_day(:'a'::uuid, '2026-11-03');
select throws_ok(format($q$select public.approve_attendance_day(%L, '2026-11-03')$q$, :'a'),
  'P0001', 'This day is already approved.', 'an approved day cannot be approved again');
select throws_ok(format($q$select public.request_attendance_correction(%L, '2026-11-03', 'again')$q$, :'a'),
  '55000', 'a correction can''t be requested for this day', 'an approved day cannot have a correction requested');
select tests.clear_authentication();

select * from finish();
rollback;

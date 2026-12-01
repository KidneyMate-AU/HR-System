begin;
select plan(12);

select tests.create_user('p34fa@t.test', 'employee', 'active', 'FixA') as a \gset
select tests.create_user('p34fadm@t.test', 'admin', 'active', 'FixAdmin') as adm \gset
update public.org_settings set reporting_tz = 'Asia/Dhaka', attendance_rules = '{}';
insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select :'a'::uuid, 'TST3401', 'Dev', d.id, '2026-01-01' from public.departments d where lower(d.name) = 'development';
insert into public.shifts (employee_id, work_date, clock_on_at, clock_off_at, original_clock_on_at)
values (:'a', '2026-11-02', '2026-11-02T03:00:00Z', '2026-11-02T11:00:00Z', '2026-11-02T03:00:00Z');
reset role;
select id as sh from public.shifts where employee_id = :'a' \gset

-- Explanations can't change an approved day.
set local role service_role;
select public.record_attendance_evaluation(:'a'::uuid, '2026-11-02', 'approved', 480, 480, 0, '[]'::jsonb) as v1 \gset
reset role;
select tests.authenticate_as(:'a'::uuid);
select throws_ok(format($q$select public.attendance_explain(%L, 'clock_on', 'Traffic')$q$, :'sh'),
  '55000', 'This day is already approved.', 'an explanation on an approved day is refused');
select tests.clear_authentication();

-- The evaluation write is skipped when the day changed since it was read.
select eval_generation as g0 from public.attendance_days where employee_id = :'a' and work_date = '2026-11-02' \gset
select public.mark_attendance_day(:'a'::uuid, '2026-11-02');
select public.mark_attendance_day(:'a'::uuid, '2026-11-02');
select is((select eval_generation from public.attendance_days where employee_id = :'a' and work_date = '2026-11-02'), :g0 + 2,
  're-flagging an already-flagged day still bumps the generation');
set local role service_role;
select is(public.record_attendance_evaluation(:'a'::uuid, '2026-11-02', 'pending_review', 480, 480, 0, '[]'::jsonb, :g0, :'v1'::uuid),
  null, 'a stale evaluation is skipped');
reset role;
select is((select needs_evaluation from public.attendance_days where employee_id = :'a' and work_date = '2026-11-02'), true,
  'and the day stays flagged');
select eval_generation as g2 from public.attendance_days where employee_id = :'a' and work_date = '2026-11-02' \gset
set local role service_role;
select isnt(public.record_attendance_evaluation(:'a'::uuid, '2026-11-02', 'approved', 480, 480, 0, '[]'::jsonb, :g2, :'v1'::uuid),
  null, 'a current evaluation is recorded');
reset role;
select is((select needs_evaluation from public.attendance_days where employee_id = :'a' and work_date = '2026-11-02'), false,
  'and it clears the flag');

-- Drive claim: one holder at a time; re-queueing does not release it.
insert into public.work_updates (id, employee_id, work_date) values ('00000000-0000-4000-8000-000000003401', :'a', '2026-11-02');
insert into public.drive_sync_jobs (work_update_id, next_attempt_at) values ('00000000-0000-4000-8000-000000003401', now() - interval '1 second');
set local role service_role;
select is((select count(*)::int from public.claim_drive_sync_job('00000000-0000-4000-8000-000000003401')), 1, 'a due job is claimed');
reset role;
update public.drive_sync_jobs set next_attempt_at = now() - interval '1 second', status = 'queued', attempts = 0
 where work_update_id = '00000000-0000-4000-8000-000000003401';
set local role service_role;
select is((select count(*)::int from public.claim_drive_sync_job('00000000-0000-4000-8000-000000003401')), 0,
  'a re-queued job is not claimed again while the claim holds');
reset role;
select tests.authenticate_as(:'a'::uuid);
select throws_ok($q$select public.claim_drive_sync_job('00000000-0000-4000-8000-000000003401')$q$, '42501', null,
  'users cannot claim sync jobs');
select tests.clear_authentication();

-- Audit triggers; the Google token ciphertext is never logged.
select is((select count(*)::int from pg_trigger t join pg_class c on c.oid = t.tgrelid
            where t.tgname = 'audit_row_change' and c.relname in
              ('work_updates', 'work_update_attachments', 'request_messages', 'task_comments', 'task_attachments', 'integration_credentials')),
  6, 'the Phase 4 tables are audited');
insert into public.integration_credentials (provider, ciphertext) values ('test-p34', 'secret-ciphertext');
select is((select count(*)::int from public.audit_log where entity_type = 'integration_credentials' and entity_id = 'test-p34'), 1,
  'a credential insert is audited by provider');
select is((select count(*)::int from public.audit_log where entity_type = 'integration_credentials' and changes::text like '%secret-ciphertext%'), 0,
  'without its ciphertext');

select * from finish();
rollback;

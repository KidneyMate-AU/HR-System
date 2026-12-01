-- Phase 3/4 final-review fixes.

-- ---------------------------------------------------------------------------
-- 1. Drive: a claim lock that re-queueing can't reset
-- ---------------------------------------------------------------------------
-- save_work_update, attachment finalize and retry only move next_attempt_at; the sync alone
-- sets and clears claimed_until, so a save during a sync can't let a second sync in.
alter table public.drive_sync_jobs add column claimed_until timestamptz;

-- Claims a due job for five minutes. Returns the job's attempts and next_attempt_at as claimed,
-- or no row if it isn't due or another sync holds it.
create function public.claim_drive_sync_job(p_work_update uuid)
returns table (attempts int, next_attempt_at timestamptz)
language sql set search_path = ''
as $$
  update public.drive_sync_jobs j set claimed_until = now() + interval '5 minutes'
   where j.work_update_id = p_work_update and j.status = 'queued' and j.next_attempt_at <= now()
     and (j.claimed_until is null or j.claimed_until < now())
  returning j.attempts, j.next_attempt_at;
$$;
revoke execute on function public.claim_drive_sync_job(uuid) from public, anon, authenticated;
grant execute on function public.claim_drive_sync_job(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Evaluation: optimistic write guarded by a generation
-- ---------------------------------------------------------------------------
alter table public.attendance_days add column eval_generation int not null default 0;

-- Any change to a day except the evaluation's own clear (a new punch re-flagging it, an approval,
-- a rejection, a status sweep) bumps the generation, so an evaluation that read the day before
-- the change is skipped and the day stays flagged.
create function public.attendance_days_bump_generation()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not (old.needs_evaluation and not new.needs_evaluation) then
    new.eval_generation := old.eval_generation + 1;
  end if;
  return new;
end;
$$;
revoke execute on function public.attendance_days_bump_generation() from public, anon, authenticated;
create trigger bump_eval_generation before update on public.attendance_days
  for each row execute function public.attendance_days_bump_generation();

-- Re-flagging an already-flagged day must still bump the generation: the update always runs.
create or replace function public.mark_attendance_day(p_employee uuid, p_date date)
returns void
language sql set search_path = ''
as $$
  insert into public.attendance_days (employee_id, work_date) values (p_employee, p_date)
  on conflict (employee_id, work_date) do update set needs_evaluation = true;
$$;

create or replace function public.review_availability(p_submission_id uuid, p_decision public.availability_status, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_sub public.availability_submissions;
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_decision = 'pending' then
    raise exception 'invalid decision' using errcode = '22023';
  end if;
  if p_decision in ('rejected', 'changes_requested') and length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  select * into v_sub from public.availability_submissions where id = p_submission_id for update;
  if not found then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;
  if v_sub.status not in ('pending', 'changes_requested') then
    raise exception 'This submission has already been decided.';
  end if;
  update public.availability_submissions
     set status = p_decision, reviewer_id = auth.uid(), reviewed_at = clock_timestamp(), review_reason = nullif(btrim(p_reason), '')
   where id = p_submission_id;
  update public.attendance_days set needs_evaluation = true
   where employee_id = v_sub.employee_id and work_date between v_sub.period_start and v_sub.period_end;
end;
$$;

-- The write and the clear are one step, and only if the day is as the evaluation read it:
-- same generation and same current version. A null expected generation means the day had no
-- row when read; then only a row this call creates qualifies. Returns null when skipped.
drop function public.record_attendance_evaluation(uuid, date, public.attendance_day_status, int, int, int, jsonb);
create function public.record_attendance_evaluation(
  p_employee uuid, p_date date, p_status public.attendance_day_status,
  p_scheduled_min int, p_net_min int, p_break_min int, p_results jsonb,
  p_expected_generation int default null, p_expected_version uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_auto boolean := p_status = 'approved';
  v_created int;
  v_day public.attendance_days;
begin
  insert into public.attendance_days (employee_id, work_date, needs_evaluation)
  values (p_employee, p_date, false)
  on conflict (employee_id, work_date) do nothing;
  get diagnostics v_created = row_count;
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = p_date for update;
  if p_expected_generation is null then
    if v_created = 0 then
      return null;
    end if;
  elsif v_day.eval_generation <> p_expected_generation
     or v_day.current_version_id is distinct from p_expected_version then
    return null;
  end if;

  insert into public.attendance_day_versions
    (employee_id, work_date, scheduled_min, net_min, break_min, rule_results, status, approval_mode, approved_at)
  values (p_employee, p_date, p_scheduled_min, p_net_min, p_break_min, p_results, p_status,
          case when v_auto then 'auto' end, case when v_auto then clock_timestamp() end)
  returning id into v_id;
  update public.attendance_days set status = p_status, current_version_id = v_id, needs_evaluation = false
   where employee_id = p_employee and work_date = p_date;
  return v_id;
end;
$$;
revoke execute on function public.record_attendance_evaluation(uuid, date, public.attendance_day_status, int, int, int, jsonb, int, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.record_attendance_evaluation(uuid, date, public.attendance_day_status, int, int, int, jsonb, int, uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- 3. Work updates: a null task list keeps the existing links
-- ---------------------------------------------------------------------------
create or replace function public.save_work_update(
  p_work_date date, p_summary text, p_links jsonb, p_task_ids uuid[] default null, p_submit boolean default false
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date;
  v_ok boolean;
  v_row public.work_updates;
  v_summary text := coalesce(trim(p_summary), '');
  v_links jsonb := coalesce(p_links, '[]'::jsonb);
  v_status public.work_update_status;
  v_tasks uuid[];
begin
  if v_uid is null or not public.is_active_user()
     or not exists (select 1 from public.employees where id = v_uid) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(v_links) <> 'array' then
    raise exception 'links must be an array' using errcode = '22023';
  end if;
  if length(v_summary) > 10000 then
    raise exception 'summary too long' using errcode = '22023';
  end if;
  if cardinality(p_task_ids) > 20 then
    raise exception 'too many tasks' using errcode = '22023';
  end if;

  select (now() at time zone reporting_tz)::date into v_today from public.org_settings;
  v_ok := p_work_date between v_today - 1 and v_today;
  if not v_ok and to_regclass('public.shifts') is not null then
    execute 'select exists (select 1 from public.shifts where employee_id = $1 and work_date = $2)'
      into v_ok using v_uid, p_work_date;
  end if;
  if not coalesce(v_ok, false) then
    raise exception 'no shift or recent work date' using errcode = '22023';
  end if;

  select * into v_row from public.work_updates
   where employee_id = v_uid and work_date = p_work_date for update;
  if found and v_row.status = 'reviewed' then
    raise exception 'update already reviewed' using errcode = '42501';
  end if;

  v_status := coalesce(v_row.status, 'pending');
  if v_summary = '' and not exists (
       select 1 from public.work_update_attachments where work_update_id = v_row.id) then
    v_status := 'pending';
  elsif p_submit and v_summary <> '' then
    v_status := 'submitted';
  end if;

  insert into public.work_updates as w (employee_id, work_date, status, summary, links, submitted_at)
  values (v_uid, p_work_date, v_status, v_summary, v_links,
          case when v_status = 'submitted' then now() end)
  on conflict (employee_id, work_date) do update
    set status = excluded.status, summary = excluded.summary, links = excluded.links,
        submitted_at = case when excluded.status = 'submitted' then now()
                            when excluded.status = 'pending' then null
                            else w.submitted_at end
  returning id into v_row.id;

  if p_task_ids is null then
    select coalesce(array_agg(task_id), '{}') into v_tasks from public.work_update_tasks where work_update_id = v_row.id;
  else
    v_tasks := p_task_ids;
    delete from public.work_update_tasks where work_update_id = v_row.id;
    insert into public.work_update_tasks (work_update_id, task_id)
    select v_row.id, t from unnest(v_tasks) t on conflict do nothing;
  end if;

  insert into public.work_update_revisions (work_update_id, summary, links, task_ids, created_by)
  values (v_row.id, v_summary, v_links, v_tasks, v_uid);

  insert into public.drive_sync_jobs (work_update_id)
  values (v_row.id)
  on conflict (work_update_id) do update
    set status = 'queued', attempts = 0, next_attempt_at = now(), last_error_code = null;

  return v_row.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Explanations can't change an approved day
-- ---------------------------------------------------------------------------
create or replace function public.attendance_explain(p_shift_id uuid, p_kind text, p_text text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_text text := btrim(p_text);
  v_shift public.shifts;
  v_other text := case p_kind when 'clock_on' then 'clock_off' else 'clock_on' end;
begin
  if not public.is_active_user() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('clock_on', 'clock_off') then
    raise exception 'invalid kind' using errcode = '22023';
  end if;
  if v_text is null or length(v_text) not between 1 and 1000 then
    raise exception 'an explanation of 1 to 1000 characters is required' using errcode = '22023';
  end if;
  perform 1 from public.employees where id = v_uid for no key update;
  select * into v_shift from public.shifts where id = p_shift_id and employee_id = v_uid for update;
  if not found then
    raise exception 'shift not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.attendance_days
              where employee_id = v_uid and work_date = v_shift.work_date and status = 'approved') then
    raise exception 'This day is already approved.' using errcode = '55000';
  end if;

  -- Still outstanding only if the other punch needed an explanation and has none yet.
  update public.shifts
     set clock_on_explanation = case when p_kind = 'clock_on' then v_text else clock_on_explanation end,
         clock_off_explanation = case when p_kind = 'clock_off' then v_text else clock_off_explanation end,
         explanation_outstanding =
           (case v_other when 'clock_on' then clock_on_explanation else clock_off_explanation end) is null
           and exists (select 1 from public.attendance_events e
                        where e.employee_id = v_uid and e.result ->> 'shiftId' = p_shift_id::text
                          and e.result ->> 'explanationRequired' = v_other)
   where id = p_shift_id;
  perform public.mark_attendance_day(v_uid, v_shift.work_date);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Missing clock-offs: also notify for a day already incomplete with an open shift
-- ---------------------------------------------------------------------------
-- An evaluation can mark the day incomplete before this sweep sees it; the open shift is
-- still past its deadline and still notified, once per shift (same dedupe key).
create or replace function public.flag_missing_clock_offs()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_rules jsonb := coalesce((select attendance_rules from public.org_settings where id), '{}');
  v_after numeric := coalesce((v_rules ->> 'missingClockOffAfterFinishMin')::numeric, 120);
  v_hours numeric := coalesce((v_rules ->> 'missingClockOffNoScheduleHours')::numeric, 14);
  v_n int;
begin
  with open_shifts as (
    select s.id, s.employee_id, s.work_date
      from public.shifts s
     where s.clock_off_at is null
       and now() > coalesce(
             (select max(a.ends_at) from public.effective_availability a
               where a.employee_id = s.employee_id and a.work_date = s.work_date) + v_after * interval '1 minute',
             s.clock_on_at + v_hours * interval '1 hour')
  ), flagged as (
    update public.attendance_days d set status = 'incomplete'
      from open_shifts o
     where d.employee_id = o.employee_id and d.work_date = o.work_date
       and d.status in ('in_progress', 'pending_review')
    returning o.id as shift_id, o.employee_id, o.work_date
  ), due as (
    select shift_id, employee_id, work_date from flagged
    union all
    select o.id, o.employee_id, o.work_date
      from open_shifts o join public.attendance_days d on d.employee_id = o.employee_id and d.work_date = o.work_date
     where d.status = 'incomplete'
  ), ins as (
    insert into public.notifications (user_id, kind, title, link, dedupe_key)
    select f.employee_id, 'missing_clock_off', 'Missing clock-off on ' || f.work_date, '/attendance',
           'missing-clock-off:' || f.shift_id
      from due f
    union all
    select a.id, 'missing_clock_off', 'Missing clock-off on ' || f.work_date,
           '/attendance/' || f.employee_id || '/' || f.work_date, 'missing-clock-off:' || f.shift_id
      from due f cross join public.app_users a where a.role = 'admin' and a.status = 'active'
    on conflict (user_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_n from flagged;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Audit the Phase 4 tables that had no trigger
-- ---------------------------------------------------------------------------
-- Same as 20261201000300, plus: integration_credentials never logs its ciphertext.
create or replace function public.audit_row_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_id_col text := coalesce(tg_argv[0], 'id');
  v_strip text[] := case tg_table_name when 'employees' then array['onboarding_draft']
                                       when 'integration_credentials' then array['ciphertext']
                                       else array[]::text[] end;
  v_old jsonb;
  v_new jsonb;
  v_changes jsonb;
  v_id text;
  v_row jsonb;
  v_actor uuid;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_actor := coalesce(
    auth.uid(),
    nullif(case when tg_op = 'INSERT'
                then coalesce(v_row ->> 'updated_by', v_row ->> 'created_by', v_row ->> 'uploaded_by', v_row ->> 'issued_by')
                else v_row ->> 'updated_by' end, '')::uuid);

  if tg_op = 'INSERT' then
    v_new := to_jsonb(new) - v_strip;
    v_changes := jsonb_build_object('old', null, 'new', v_new);
    v_id := coalesce(v_new ->> v_id_col, v_new ->> 'key');
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old) - v_strip;
    v_changes := jsonb_build_object('old', v_old, 'new', null);
    v_id := coalesce(v_old ->> v_id_col, v_old ->> 'key');
  else
    v_old := to_jsonb(old) - v_strip;
    v_new := to_jsonb(new) - v_strip;
    v_id := coalesce(v_new ->> v_id_col, v_new ->> 'key');
    select coalesce(jsonb_object_agg(n.key, n.value), '{}'),
           coalesce(jsonb_object_agg(n.key, v_old -> n.key), '{}')
      into v_new, v_old
      from jsonb_each(to_jsonb(new) - v_strip) n
     where n.key <> 'updated_at' and n.value is distinct from (v_old -> n.key);
    if tg_table_name = 'employees' and v_new = '{}'::jsonb then
      return null;
    end if;
    v_changes := jsonb_build_object('old', v_old, 'new', v_new);
  end if;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, changes)
  values (v_actor, tg_op, tg_table_name, v_id, v_changes);
  return null;
end;
$$;
revoke execute on function public.audit_row_change() from public, anon, authenticated, service_role;

create trigger audit_row_change after insert or update or delete on public.work_updates
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.work_update_attachments
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.request_messages
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.task_comments
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.task_attachments
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.integration_credentials
  for each row execute function public.audit_row_change('provider');

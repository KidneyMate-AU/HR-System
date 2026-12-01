-- Phase 3 attendance: shifts, breaks, append-only punch events, day status and versions,
-- corrections, and the punch state machine. Employees and admins write only through RPCs.
-- Also: availability windows must carry the work date of their start in the reporting zone,
-- a submission is decided once, and approving availability marks attendance days for re-evaluation.

create extension if not exists btree_gist with schema extensions;
-- pg_cron's control file pins it to pg_catalog (not relocatable), so WITH SCHEMA extensions
-- would fail on a fresh database. It creates its own `cron` schema either way.
create extension if not exists pg_cron;

create type public.attendance_day_status as enum
  ('in_progress', 'pending_review', 'approved', 'rejected', 'incomplete', 'correction_requested');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  work_date date not null,
  clock_on_at timestamptz not null,
  clock_off_at timestamptz,
  original_clock_on_at timestamptz not null,
  original_clock_off_at timestamptz,
  clock_on_explanation text,
  clock_off_explanation text,
  explanation_outstanding boolean not null default false,
  source text not null default 'live' check (source in ('live', 'correction', 'import')),
  created_at timestamptz not null default now(),
  check (clock_off_at is null or clock_off_at > clock_on_at),
  exclude using gist (employee_id with =, tstzrange(clock_on_at, coalesce(clock_off_at, 'infinity')) with &&)
);
create unique index shifts_one_open_key on public.shifts (employee_id) where clock_off_at is null;
create index shifts_employee_date_idx on public.shifts (employee_id, work_date);

create table public.breaks (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.shifts (id),
  start_at timestamptz not null,
  end_at timestamptz,
  original_start_at timestamptz not null,
  original_end_at timestamptz,
  check (end_at is null or end_at > start_at),
  exclude using gist (shift_id with =, tstzrange(start_at, coalesce(end_at, 'infinity')) with &&)
);
create unique index breaks_one_open_key on public.breaks (shift_id) where end_at is null;

create table public.attendance_events (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  action text not null check (action in ('clock_on', 'start_break', 'end_break', 'clock_off')),
  idempotency_key text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  unique (employee_id, idempotency_key)
);

create table public.attendance_days (
  employee_id uuid not null references public.employees (id),
  work_date date not null,
  status public.attendance_day_status not null default 'in_progress',
  needs_evaluation boolean not null default true,
  current_version_id uuid,
  primary key (employee_id, work_date)
);
create index attendance_days_needs_evaluation_idx on public.attendance_days (work_date) where needs_evaluation;

create table public.attendance_day_versions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null,
  work_date date not null,
  evaluated_at timestamptz not null default now(),
  scheduled_min int,
  net_min int,
  break_min int,
  rule_results jsonb not null default '[]',
  status public.attendance_day_status not null,
  approval_mode text check (approval_mode in ('auto', 'manual')),
  approved_by uuid references public.app_users (id),
  approved_at timestamptz,
  foreign key (employee_id, work_date) references public.attendance_days (employee_id, work_date)
);
create index attendance_day_versions_day_idx on public.attendance_day_versions (employee_id, work_date, evaluated_at);
alter table public.attendance_days
  add foreign key (current_version_id) references public.attendance_day_versions (id);

-- shift_id is always set (the break's shift for a break correction), so RLS can follow it.
create table public.attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid references public.shifts (id),
  break_id uuid references public.breaks (id),
  field text not null check (field in ('clock_on_at', 'clock_off_at', 'start_at', 'end_at')),
  before_value timestamptz,
  after_value timestamptz,
  reason text not null check (length(reason) between 5 and 500),
  actor_id uuid not null references public.app_users (id),
  created_at timestamptz not null default now(),
  check (shift_id is not null or break_id is not null)
);
create index attendance_corrections_shift_idx on public.attendance_corrections (shift_id);

-- ---------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------
-- Originals are copied from the punch values on insert. original_clock_off_at may go from null
-- to the clock-off once (the clock_off punch sets it); a correction never touches originals.
create function public.shifts_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.original_clock_on_at := new.clock_on_at;
    new.original_clock_off_at := new.clock_off_at;
    return new;
  end if;
  if new.employee_id <> old.employee_id
     or new.original_clock_on_at is distinct from old.original_clock_on_at
     or (old.original_clock_off_at is not null and new.original_clock_off_at is distinct from old.original_clock_off_at)
     or (old.original_clock_off_at is null and new.original_clock_off_at is not null
         and new.original_clock_off_at is distinct from new.clock_off_at) then
    raise exception 'original punch values are immutable' using errcode = '55000';
  end if;
  if exists (select 1 from public.breaks b
              where b.shift_id = new.id
                and (b.start_at < new.clock_on_at
                     or coalesce(b.end_at, 'infinity') > coalesce(new.clock_off_at, 'infinity'))) then
    raise exception 'a break must lie inside its shift' using errcode = '23514';
  end if;
  return new;
end;
$$;

create function public.breaks_guard()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_shift public.shifts;
begin
  if tg_op = 'INSERT' then
    new.original_start_at := new.start_at;
    new.original_end_at := new.end_at;
  elsif new.shift_id <> old.shift_id
     or new.original_start_at is distinct from old.original_start_at
     or (old.original_end_at is not null and new.original_end_at is distinct from old.original_end_at)
     or (old.original_end_at is null and new.original_end_at is not null
         and new.original_end_at is distinct from new.end_at) then
    raise exception 'original punch values are immutable' using errcode = '55000';
  end if;
  select * into v_shift from public.shifts where id = new.shift_id;
  if new.start_at < v_shift.clock_on_at
     or coalesce(new.end_at, 'infinity') > coalesce(v_shift.clock_off_at, 'infinity') then
    raise exception 'a break must lie inside its shift' using errcode = '23514';
  end if;
  return new;
end;
$$;

create function public.forbid_change()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '55000';
end;
$$;

create trigger shifts_guard before insert or update on public.shifts
  for each row execute function public.shifts_guard();
create trigger breaks_guard before insert or update on public.breaks
  for each row execute function public.breaks_guard();
create trigger append_only before update or delete on public.attendance_events
  for each row execute function public.forbid_change();
create trigger append_only before update or delete on public.attendance_corrections
  for each row execute function public.forbid_change();

-- attendance_events is itself the punch log, so it has no audit trigger.
create trigger audit_row_change after insert or update or delete on public.shifts
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.breaks
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.attendance_days
  for each row execute function public.audit_row_change('employee_id');
create trigger audit_row_change after insert or update or delete on public.attendance_day_versions
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.attendance_corrections
  for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------
create function public.attendance_work_date(p_at timestamptz)
returns date
language sql stable set search_path = ''
as $$
  select (p_at at time zone coalesce((select reporting_tz from public.org_settings where id), 'Asia/Dhaka'))::date;
$$;

create function public.mark_attendance_day(p_employee uuid, p_date date)
returns void
language sql set search_path = ''
as $$
  insert into public.attendance_days (employee_id, work_date) values (p_employee, p_date)
  on conflict (employee_id, work_date) do update set needs_evaluation = true
   where not public.attendance_days.needs_evaluation;
$$;

-- ---------------------------------------------------------------------------
-- Punch state machine
-- ---------------------------------------------------------------------------
create function public.attendance_punch(p_action text, p_key text, p_end_open_break boolean default false)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_event public.attendance_events;
  v_shift public.shifts;
  v_break public.breaks;
  v_rules jsonb;
  v_tol numeric;
  v_ref timestamptz;
  v_explain text;
  v_state text;
  v_result jsonb;
begin
  if not public.is_active_user() or not exists (select 1 from public.employees where id = v_uid) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('clock_on', 'start_break', 'end_break', 'clock_off') then
    raise exception 'invalid action' using errcode = '22023';
  end if;
  if p_key is null or length(p_key) not between 1 and 200 then
    raise exception 'an idempotency key is required' using errcode = '22023';
  end if;

  -- Serialises this employee's punches, so a retried key sees the first call's event.
  perform 1 from public.employees where id = v_uid for no key update;

  select * into v_event from public.attendance_events where employee_id = v_uid and idempotency_key = p_key;
  if found then
    if v_event.action <> p_action then
      raise exception 'idempotency key reused for a different action' using errcode = '22023';
    end if;
    return v_event.result;
  end if;

  select * into v_shift from public.shifts where employee_id = v_uid and clock_off_at is null;
  if v_shift.id is not null then
    select * into v_break from public.breaks where shift_id = v_shift.id and end_at is null;
  end if;

  if p_action = 'clock_on' then
    if v_shift.id is not null then
      raise exception 'already clocked on' using errcode = '55000';
    end if;
    insert into public.shifts (employee_id, work_date, clock_on_at)
    values (v_uid, public.attendance_work_date(v_now), v_now)
    returning * into v_shift;
  elsif v_shift.id is null then
    raise exception 'not clocked on' using errcode = '55000';
  elsif p_action = 'start_break' then
    if v_break.id is not null then
      raise exception 'already on a break' using errcode = '55000';
    end if;
    insert into public.breaks (shift_id, start_at) values (v_shift.id, v_now) returning * into v_break;
  elsif p_action = 'end_break' then
    if v_break.id is null then
      raise exception 'not on a break' using errcode = '55000';
    end if;
    update public.breaks set end_at = v_now, original_end_at = v_now where id = v_break.id;
    v_break := null;
  else -- clock_off
    if v_break.id is not null then
      if not coalesce(p_end_open_break, false) then
        raise exception 'on a break: confirm ending it to clock off' using errcode = '55000';
      end if;
      update public.breaks set end_at = v_now, original_end_at = v_now where id = v_break.id;
      v_break := null;
    end if;
    update public.shifts set clock_off_at = v_now, original_clock_off_at = v_now
     where id = v_shift.id returning * into v_shift;
  end if;

  -- Tolerance against the work date's approved windows: clock-on vs the first window still
  -- running, clock-off vs the last window the shift overlaps. Minute precision, inclusive.
  -- No windows: nothing to explain; the evaluator sends the day to review.
  if p_action in ('clock_on', 'clock_off')
     and exists (select 1 from public.effective_availability
                  where employee_id = v_uid and work_date = v_shift.work_date) then
    v_rules := coalesce((select attendance_rules from public.org_settings where id), '{}');
    if p_action = 'clock_on' then
      v_tol := coalesce((v_rules ->> 'clockOnToleranceMin')::numeric, 30);
      select min(starts_at) into v_ref from public.effective_availability
       where employee_id = v_uid and work_date = v_shift.work_date and ends_at > v_now;
    else
      v_tol := coalesce((v_rules ->> 'clockOffToleranceMin')::numeric, 30);
      select max(ends_at) into v_ref from public.effective_availability
       where employee_id = v_uid and work_date = v_shift.work_date
         and starts_at < v_now and ends_at > v_shift.clock_on_at;
    end if;
    if v_ref is null
       or abs(extract(epoch from date_trunc('minute', v_now) - date_trunc('minute', v_ref))) / 60 > v_tol then
      v_explain := p_action;
      update public.shifts set explanation_outstanding = true where id = v_shift.id;
    end if;
  end if;

  perform public.mark_attendance_day(v_uid, v_shift.work_date);

  v_state := case when v_shift.clock_off_at is not null then 'off'
                  when v_break.id is not null then 'on_break'
                  else 'working' end;
  v_result := jsonb_build_object(
    'state', v_state,
    'shiftId', v_shift.id,
    'clockOnAt', case when v_state <> 'off' then v_shift.clock_on_at end,
    'breakStartAt', v_break.start_at,
    'explanationRequired', v_explain);
  insert into public.attendance_events (employee_id, action, idempotency_key, result)
  values (v_uid, p_action, p_key, v_result);
  return v_result;
end;
$$;

create function public.attendance_explain(p_shift_id uuid, p_kind text, p_text text)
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
-- Admin corrections
-- ---------------------------------------------------------------------------
create function public.attendance_correct(p_shift_id uuid, p_field text, p_value timestamptz, p_reason text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_shift public.shifts;
  v_before timestamptz;
  v_date date;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_field is null or p_field not in ('clock_on_at', 'clock_off_at') or p_value is null then
    raise exception 'invalid correction' using errcode = '22023';
  end if;
  perform 1 from public.employees e join public.shifts s on s.employee_id = e.id
   where s.id = p_shift_id for no key update of e;
  select * into v_shift from public.shifts where id = p_shift_id for update;
  if not found then
    raise exception 'shift not found' using errcode = 'P0002';
  end if;
  v_before := case p_field when 'clock_on_at' then v_shift.clock_on_at else v_shift.clock_off_at end;
  if v_before is not distinct from p_value then
    raise exception 'the value is unchanged' using errcode = '22023';
  end if;

  insert into public.attendance_corrections (shift_id, field, before_value, after_value, reason, actor_id)
  values (p_shift_id, p_field, v_before, p_value, btrim(p_reason), auth.uid())
  returning id into v_id;
  update public.shifts
     set clock_on_at = case when p_field = 'clock_on_at' then p_value else clock_on_at end,
         clock_off_at = case when p_field = 'clock_off_at' then p_value else clock_off_at end,
         work_date = case when p_field = 'clock_on_at' then public.attendance_work_date(p_value) else work_date end
   where id = p_shift_id
  returning work_date into v_date;

  perform public.mark_attendance_day(v_shift.employee_id, v_shift.work_date);
  if v_date <> v_shift.work_date then
    perform public.mark_attendance_day(v_shift.employee_id, v_date);
  end if;
  return v_id;
end;
$$;

create function public.attendance_correct_break(p_break_id uuid, p_field text, p_value timestamptz, p_reason text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_break public.breaks;
  v_shift public.shifts;
  v_before timestamptz;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_field is null or p_field not in ('start_at', 'end_at') or p_value is null then
    raise exception 'invalid correction' using errcode = '22023';
  end if;
  perform 1 from public.employees e join public.shifts s on s.employee_id = e.id
    join public.breaks b on b.shift_id = s.id
   where b.id = p_break_id for no key update of e;
  select * into v_break from public.breaks where id = p_break_id for update;
  if not found then
    raise exception 'break not found' using errcode = 'P0002';
  end if;
  select * into v_shift from public.shifts where id = v_break.shift_id;
  v_before := case p_field when 'start_at' then v_break.start_at else v_break.end_at end;
  if v_before is not distinct from p_value then
    raise exception 'the value is unchanged' using errcode = '22023';
  end if;

  insert into public.attendance_corrections (shift_id, break_id, field, before_value, after_value, reason, actor_id)
  values (v_shift.id, p_break_id, p_field, v_before, p_value, btrim(p_reason), auth.uid())
  returning id into v_id;
  update public.breaks
     set start_at = case when p_field = 'start_at' then p_value else start_at end,
         end_at = case when p_field = 'end_at' then p_value else end_at end
   where id = p_break_id;
  perform public.mark_attendance_day(v_shift.employee_id, v_shift.work_date);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Availability fixes
-- ---------------------------------------------------------------------------
create or replace function public.submit_availability(
  p_period_start date, p_period_end date, p_entry_tz text, p_windows jsonb, p_request_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.app_users u join public.employees e on e.id = u.id
                  where u.id = auth.uid() and u.status = 'active') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_period_start is null or p_period_end is null or jsonb_typeof(p_windows) is distinct from 'array' then
    raise exception 'period and windows are required' using errcode = '22023';
  end if;

  drop table if exists pg_temp.aw_in;
  create temporary table pg_temp.aw_in on commit drop as
    select * from jsonb_to_recordset(p_windows)
      as x (work_date date, starts_at timestamptz, ends_at timestamptz, unavailable boolean);

  if exists (select 1 from pg_temp.aw_in where work_date is null
                or work_date not between p_period_start and p_period_end
                or (coalesce(unavailable, false) and (starts_at is not null or ends_at is not null))
                or (not coalesce(unavailable, false) and (starts_at is null or ends_at is null or ends_at <= starts_at))) then
    raise exception 'invalid availability window' using errcode = '22023';
  end if;
  if exists (select 1 from pg_temp.aw_in
              where not coalesce(unavailable, false) and work_date <> public.attendance_work_date(starts_at)) then
    raise exception 'a window''s work date must be its start date in the reporting zone' using errcode = '22023';
  end if;
  if exists (select 1 from pg_temp.aw_in a join pg_temp.aw_in b
               on a.work_date = b.work_date and a.ctid < b.ctid
              where coalesce(a.unavailable, false) or coalesce(b.unavailable, false)
                 or (a.starts_at < b.ends_at and b.starts_at < a.ends_at)) then
    raise exception 'availability windows overlap on one date' using errcode = '22023';
  end if;

  insert into public.availability_submissions (employee_id, period_start, period_end, entry_tz, request_id)
  values (auth.uid(), p_period_start, p_period_end, p_entry_tz, p_request_id)
  returning id into v_id;
  insert into public.availability_windows (submission_id, work_date, starts_at, ends_at, unavailable)
  select v_id, work_date, starts_at, ends_at, coalesce(unavailable, false) from pg_temp.aw_in;
  return v_id;
end;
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
   where employee_id = v_sub.employee_id and work_date between v_sub.period_start and v_sub.period_end
     and not needs_evaluation;
end;
$$;

drop policy availability_requests_insert on public.availability_requests;
create policy availability_requests_insert on public.availability_requests for insert to authenticated
  with check (created_by = auth.uid() and public.is_admin());

-- ---------------------------------------------------------------------------
-- Execute privileges
-- ---------------------------------------------------------------------------
revoke execute on function public.shifts_guard(), public.breaks_guard(), public.forbid_change(),
  public.attendance_work_date(timestamptz), public.mark_attendance_day(uuid, date)
  from public, anon, authenticated, service_role;
revoke execute on function public.attendance_punch(text, text, boolean), public.attendance_explain(uuid, text, text),
  public.attendance_correct(uuid, text, timestamptz, text), public.attendance_correct_break(uuid, text, timestamptz, text)
  from public, anon, service_role;
grant execute on function public.attendance_punch(text, text, boolean), public.attendance_explain(uuid, text, text),
  public.attendance_correct(uuid, text, timestamptz, text), public.attendance_correct_break(uuid, text, timestamptz, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- RLS and grants: read-only for authenticated; every write goes through the RPCs above.
-- ---------------------------------------------------------------------------
alter table public.shifts enable row level security;
alter table public.breaks enable row level security;
alter table public.attendance_events enable row level security;
alter table public.attendance_days enable row level security;
alter table public.attendance_day_versions enable row level security;
alter table public.attendance_corrections enable row level security;

revoke all on public.shifts, public.breaks, public.attendance_events, public.attendance_days,
  public.attendance_day_versions, public.attendance_corrections from anon, authenticated;
grant select on public.shifts, public.breaks, public.attendance_days, public.attendance_day_versions,
  public.attendance_corrections to authenticated;

create policy shifts_select on public.shifts for select to authenticated
  using (public.is_admin() or employee_id = auth.uid());
create policy breaks_select on public.breaks for select to authenticated
  using (exists (select 1 from public.shifts s where s.id = shift_id));
create policy attendance_days_select on public.attendance_days for select to authenticated
  using (public.is_admin() or employee_id = auth.uid());
create policy attendance_day_versions_select on public.attendance_day_versions for select to authenticated
  using (public.is_admin() or employee_id = auth.uid());
create policy attendance_corrections_select on public.attendance_corrections for select to authenticated
  using (exists (select 1 from public.shifts s where s.id = shift_id));

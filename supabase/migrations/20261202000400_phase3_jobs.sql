-- Phase 3 jobs: day evaluation write, admin approve/reject, and the missing clock-off sweep.
-- Official figures for a day are its latest version with approved_at set; a newer unapproved
-- version is an unresolved revision.

-- One transaction for "insert version, point the day at it". The caller clears needs_evaluation
-- before reading the day's data, so a punch landing mid-evaluation re-flags the day.
create function public.record_attendance_evaluation(
  p_employee uuid, p_date date, p_status public.attendance_day_status,
  p_scheduled_min int, p_net_min int, p_break_min int, p_results jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_auto boolean := p_status = 'approved';
begin
  insert into public.attendance_days (employee_id, work_date, needs_evaluation)
  values (p_employee, p_date, false)
  on conflict (employee_id, work_date) do nothing;
  perform 1 from public.attendance_days where employee_id = p_employee and work_date = p_date for update;

  insert into public.attendance_day_versions
    (employee_id, work_date, scheduled_min, net_min, break_min, rule_results, status, approval_mode, approved_at)
  values (p_employee, p_date, p_scheduled_min, p_net_min, p_break_min, p_results, p_status,
          case when v_auto then 'auto' end, case when v_auto then clock_timestamp() end)
  returning id into v_id;
  update public.attendance_days set status = p_status, current_version_id = v_id
   where employee_id = p_employee and work_date = p_date;
  return v_id;
end;
$$;

create function public.approve_attendance_day(p_employee uuid, p_date date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_day public.attendance_days;
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = p_date for update;
  if not found or v_day.current_version_id is null then
    raise exception 'day not found' using errcode = 'P0002';
  end if;
  if v_day.status in ('incomplete', 'in_progress') or v_day.needs_evaluation then
    raise exception 'this day cannot be approved yet' using errcode = '55000';
  end if;
  update public.attendance_day_versions
     set status = 'approved', approval_mode = 'manual', approved_by = auth.uid(), approved_at = clock_timestamp()
   where id = v_day.current_version_id;
  update public.attendance_days set status = 'approved' where employee_id = p_employee and work_date = p_date;
end;
$$;

-- A rejection is a new, unapproved version carrying the reason. Approved days change by correction only.
create function public.reject_attendance_day(p_employee uuid, p_date date, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_day public.attendance_days;
  v_cur public.attendance_day_versions;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = p_date for update;
  if not found or v_day.current_version_id is null then
    raise exception 'day not found' using errcode = 'P0002';
  end if;
  if v_day.status in ('incomplete', 'in_progress', 'approved') or v_day.needs_evaluation then
    raise exception 'this day cannot be rejected' using errcode = '55000';
  end if;
  select * into v_cur from public.attendance_day_versions where id = v_day.current_version_id;
  insert into public.attendance_day_versions
    (employee_id, work_date, scheduled_min, net_min, break_min, rule_results, status)
  values (p_employee, p_date, v_cur.scheduled_min, v_cur.net_min, v_cur.break_min,
          v_cur.rule_results || jsonb_build_array(jsonb_build_object('rule', 'review', 'passed', false, 'detail', btrim(p_reason))),
          'rejected')
  returning id into v_id;
  update public.attendance_days set status = 'rejected', current_version_id = v_id
   where employee_id = p_employee and work_date = p_date;
end;
$$;

-- Status only: an open shift past its deadline marks its day incomplete. It never invents a clock-off.
-- The deadline is the last approved window end plus the grace, or clock-on plus the no-schedule hours.
create function public.flag_missing_clock_offs()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_rules jsonb := coalesce((select attendance_rules from public.org_settings where id), '{}');
  v_after numeric := coalesce((v_rules ->> 'missingClockOffAfterFinishMin')::numeric, 120);
  v_hours numeric := coalesce((v_rules ->> 'missingClockOffNoScheduleHours')::numeric, 14);
  v_n int;
begin
  update public.attendance_days d set status = 'incomplete'
    from (select s.employee_id, s.work_date, s.clock_on_at,
                 (select max(a.ends_at) from public.effective_availability a
                   where a.employee_id = s.employee_id and a.work_date = s.work_date) as fin
            from public.shifts s where s.clock_off_at is null) o
   where d.employee_id = o.employee_id and d.work_date = o.work_date
     and d.status in ('in_progress', 'pending_review')
     and now() > case when o.fin is not null then o.fin + v_after * interval '1 minute'
                      else o.clock_on_at + v_hours * interval '1 hour' end;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Corrections: not in the future, explicit reason check, and the shift is marked as corrected.
create or replace function public.attendance_correct(p_shift_id uuid, p_field text, p_value timestamptz, p_reason text)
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
  if p_value > now() then
    raise exception 'Corrections can''t be in the future.' using errcode = '22023';
  end if;
  if p_reason is null or length(btrim(p_reason)) not between 5 and 500 then
    raise exception 'Give a reason (5–500 characters).' using errcode = '22023';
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
         source = 'correction',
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

create or replace function public.attendance_correct_break(p_break_id uuid, p_field text, p_value timestamptz, p_reason text)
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
  if p_value > now() then
    raise exception 'Corrections can''t be in the future.' using errcode = '22023';
  end if;
  if p_reason is null or length(btrim(p_reason)) not between 5 and 500 then
    raise exception 'Give a reason (5–500 characters).' using errcode = '22023';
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
  update public.shifts set source = 'correction' where id = v_shift.id;
  perform public.mark_attendance_day(v_shift.employee_id, v_shift.work_date);
  return v_id;
end;
$$;

revoke execute on function public.record_attendance_evaluation(uuid, date, public.attendance_day_status, int, int, int, jsonb),
  public.flag_missing_clock_offs(), public.approve_attendance_day(uuid, date), public.reject_attendance_day(uuid, date, text)
  from public, anon, authenticated, service_role;
grant execute on function public.record_attendance_evaluation(uuid, date, public.attendance_day_status, int, int, int, jsonb),
  public.flag_missing_clock_offs() to service_role;
grant execute on function public.approve_attendance_day(uuid, date), public.reject_attendance_day(uuid, date, text)
  to authenticated;

revoke execute on function public.attendance_correct(uuid, text, timestamptz, text), public.attendance_correct_break(uuid, text, timestamptz, text)
  from public, anon, service_role;
grant execute on function public.attendance_correct(uuid, text, timestamptz, text), public.attendance_correct_break(uuid, text, timestamptz, text)
  to authenticated;

select cron.schedule('flag-missing-clock-offs', '*/10 * * * *', 'select public.flag_missing_clock_offs()');

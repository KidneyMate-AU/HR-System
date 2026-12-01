-- Admin asks the staff member to correct a day: a new unapproved version carrying the note,
-- like a rejection. Approved days change by correction only, so they are refused here.
create function public.request_attendance_correction(p_employee uuid, p_date date, p_note text)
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
  if p_note is null or btrim(p_note) = '' then
    raise exception 'a note is required' using errcode = '22023';
  end if;
  select * into v_day from public.attendance_days where employee_id = p_employee and work_date = p_date for update;
  if not found or v_day.current_version_id is null then
    raise exception 'day not found' using errcode = 'P0002';
  end if;
  if v_day.status in ('in_progress', 'approved') or v_day.needs_evaluation then
    raise exception 'a correction can''t be requested for this day' using errcode = '55000';
  end if;
  select * into v_cur from public.attendance_day_versions where id = v_day.current_version_id;
  insert into public.attendance_day_versions
    (employee_id, work_date, scheduled_min, net_min, break_min, rule_results, status)
  values (p_employee, p_date, v_cur.scheduled_min, v_cur.net_min, v_cur.break_min,
          v_cur.rule_results || jsonb_build_array(jsonb_build_object('rule', 'review', 'passed', false, 'detail', btrim(p_note))),
          'correction_requested')
  returning id into v_id;
  update public.attendance_days set status = 'correction_requested', current_version_id = v_id
   where employee_id = p_employee and work_date = p_date;
end;
$$;

revoke execute on function public.request_attendance_correction(uuid, date, text) from public, anon, service_role;
grant execute on function public.request_attendance_correction(uuid, date, text) to authenticated;

-- Re-approving would rewrite an auto approval as manual, so an approved day is refused.
create or replace function public.approve_attendance_day(p_employee uuid, p_date date)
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
  if v_day.status = 'approved' then
    raise exception 'This day is already approved.' using errcode = 'P0001';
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

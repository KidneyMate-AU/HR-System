-- Phase 3/4 integration: a missing clock-off notifies the person and every active admin.
-- Same insert as notify(); the dedupe key makes a re-run a no-op. Titles carry no explanations.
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
    select s.id, s.employee_id, s.work_date, s.clock_on_at,
           (select max(a.ends_at) from public.effective_availability a
             where a.employee_id = s.employee_id and a.work_date = s.work_date) as fin
      from public.shifts s where s.clock_off_at is null
  ), flagged as (
    update public.attendance_days d set status = 'incomplete'
      from open_shifts o
     where d.employee_id = o.employee_id and d.work_date = o.work_date
       and d.status in ('in_progress', 'pending_review')
       and now() > case when o.fin is not null then o.fin + v_after * interval '1 minute'
                        else o.clock_on_at + v_hours * interval '1 hour' end
    returning o.id as shift_id, o.employee_id, o.work_date
  ), ins as (
    insert into public.notifications (user_id, kind, title, link, dedupe_key)
    select f.employee_id, 'missing_clock_off', 'Missing clock-off on ' || f.work_date, '/attendance',
           'missing-clock-off:' || f.shift_id
      from flagged f
    union all
    select a.id, 'missing_clock_off', 'Missing clock-off on ' || f.work_date,
           '/attendance/' || f.employee_id || '/' || f.work_date, 'missing-clock-off:' || f.shift_id
      from flagged f cross join public.app_users a where a.role = 'admin' and a.status = 'active'
    on conflict (user_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_n from flagged;
  return v_n;
end;
$$;

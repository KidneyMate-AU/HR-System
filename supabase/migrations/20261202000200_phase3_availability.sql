-- Phase 3 availability: admin-created requests, employee submissions with windows, review,
-- and the effective_availability view. Employees write only through submit_availability.

create type public.availability_status as enum ('pending', 'approved', 'rejected', 'changes_requested');

create table public.availability_requests (
  id uuid primary key default gen_random_uuid(),
  period_start date not null,
  period_end date not null,
  message text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  check (period_end = period_start + 13)
);

create table public.availability_submissions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  period_start date not null,
  period_end date not null,
  entry_tz text not null check (entry_tz in ('Asia/Dhaka', 'Australia/Melbourne')),
  status public.availability_status not null default 'pending',
  request_id uuid references public.availability_requests (id),
  reviewer_id uuid,
  reviewed_at timestamptz,
  review_reason text,
  created_at timestamptz not null default now(),
  check (period_end >= period_start and period_end - period_start <= 13)
);
create index availability_submissions_employee_idx on public.availability_submissions (employee_id, period_start);

create table public.availability_windows (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.availability_submissions (id),
  work_date date not null,
  starts_at timestamptz,
  ends_at timestamptz,
  unavailable boolean not null default false,
  check (ends_at is null or ends_at > starts_at),
  check ((unavailable and starts_at is null and ends_at is null)
      or (not unavailable and starts_at is not null and ends_at is not null))
);
create index availability_windows_submission_idx on public.availability_windows (submission_id, work_date);

-- Per employee and date: the windows of the latest approved submission covering that date.
-- A pending or rejected submission never replaces an approved one. Unavailable markers give no rows.
create view public.effective_availability with (security_invoker = true) as
select s.employee_id, w.work_date, w.starts_at, w.ends_at, s.id as submission_id
  from public.availability_submissions s
  join public.availability_windows w on w.submission_id = s.id
 where s.status = 'approved' and not w.unavailable
   and s.id = (select s2.id from public.availability_submissions s2
                where s2.employee_id = s.employee_id and s2.status = 'approved'
                  and w.work_date between s2.period_start and s2.period_end
                order by s2.reviewed_at desc, s2.created_at desc limit 1);

create trigger audit_row_change after insert or update or delete on public.availability_requests
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.availability_submissions
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.availability_windows
  for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
create function public.submit_availability(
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

create function public.review_availability(p_submission_id uuid, p_decision public.availability_status, p_reason text)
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
  update public.availability_submissions
     set status = p_decision, reviewer_id = auth.uid(), reviewed_at = clock_timestamp(), review_reason = nullif(btrim(p_reason), '')
   where id = p_submission_id;
  -- TODO(Task 5): mark attendance_days for v_sub.employee_id between v_sub.period_start and
  -- v_sub.period_end for re-evaluation once public.attendance_days exists.
end;
$$;

revoke execute on function public.submit_availability(date, date, text, jsonb, uuid) from public, anon, service_role;
revoke execute on function public.review_availability(uuid, public.availability_status, text) from public, anon, service_role;
grant execute on function public.submit_availability(date, date, text, jsonb, uuid) to authenticated;
grant execute on function public.review_availability(uuid, public.availability_status, text) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS and grants
-- ---------------------------------------------------------------------------
alter table public.availability_requests enable row level security;
alter table public.availability_submissions enable row level security;
alter table public.availability_windows enable row level security;

revoke all on public.availability_requests, public.availability_submissions, public.availability_windows,
  public.effective_availability from anon, authenticated;
grant select on public.availability_submissions, public.availability_windows, public.effective_availability to authenticated;
grant select, insert on public.availability_requests to authenticated;

create policy availability_requests_select on public.availability_requests for select to authenticated
  using (public.is_admin() or exists (select 1 from public.app_users u where u.id = auth.uid() and u.status = 'active'));
create policy availability_requests_insert on public.availability_requests for insert to authenticated
  with check (public.is_admin());
create policy availability_submissions_select on public.availability_submissions for select to authenticated
  using (public.is_admin() or employee_id = auth.uid());
create policy availability_windows_select on public.availability_windows for select to authenticated
  using (exists (select 1 from public.availability_submissions s where s.id = submission_id));

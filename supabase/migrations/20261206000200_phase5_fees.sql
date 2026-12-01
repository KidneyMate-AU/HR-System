-- Phase 5 Task 2: effective-dated service fee terms, agreed month targets and service_statement().
-- Money: amounts numeric(14,2), rates and hours numeric(12,4); each line amount is rounded once, half-up.

create type public.fee_method as enum ('proportional_monthly', 'fixed_monthly', 'hourly');
create type public.fee_target_basis as enum ('fixed', 'calendar', 'agreed');
create type public.additional_hours_policy as enum ('standard_rate', 'separate_rate', 'included', 'requires_approval');
create type public.payment_frequency as enum ('monthly');

create table public.service_fee_terms (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  effective_from date not null,
  method public.fee_method not null,
  monthly_fee numeric(14,2) check (monthly_fee > 0),
  hourly_rate numeric(12,4) check (hourly_rate > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  weekly_target_hours numeric(12,4) check (weekly_target_hours > 0),
  monthly_target_hours numeric(12,4) check (monthly_target_hours > 0),
  target_basis public.fee_target_basis not null default 'fixed',
  additional_hours_policy public.additional_hours_policy not null default 'standard_rate',
  additional_rate numeric(12,4) check (additional_rate > 0),
  reimbursements_allowed boolean not null default true,
  payment_frequency public.payment_frequency not null default 'monthly',
  payment_terms_days int check (payment_terms_days between 0 and 365),
  reason text not null check (length(btrim(reason)) between 5 and 500),
  agreement_id uuid references public.offer_letters (id),
  created_by uuid default auth.uid() references public.app_users (id),
  created_at timestamptz not null default now(),
  unique (employee_id, effective_from),
  check (method = 'hourly' or monthly_fee is not null),
  check (method <> 'hourly' or hourly_rate is not null),
  check (additional_hours_policy <> 'separate_rate' or additional_rate is not null),
  check (method <> 'proportional_monthly'
         or (target_basis = 'calendar' and weekly_target_hours is not null)
         or (target_basis <> 'calendar' and monthly_target_hours is not null))
);

-- The explicitly agreed whole-month target, used when target_basis = 'agreed'.
create table public.service_month_targets (
  employee_id uuid not null references public.employees (id),
  month date not null check (extract(day from month) = 1),
  target_hours numeric(12,4) not null check (target_hours > 0),
  reason text not null check (length(btrim(reason)) between 5 and 500),
  created_by uuid default auth.uid() references public.app_users (id),
  created_at timestamptz not null default now(),
  primary key (employee_id, month)
);

create trigger insert_only before update or delete on public.service_fee_terms
  for each row execute function public.forbid_change();
create trigger insert_only before update or delete on public.service_month_targets
  for each row execute function public.forbid_change();
create trigger audit_row_change after insert or update or delete on public.service_fee_terms
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.service_month_targets
  for each row execute function public.audit_row_change('employee_id');

alter table public.service_fee_terms enable row level security;
alter table public.service_month_targets enable row level security;
revoke all on public.service_fee_terms, public.service_month_targets from public, anon, authenticated, service_role;
grant select, insert on public.service_fee_terms, public.service_month_targets to authenticated, service_role;
create policy service_fee_terms_select on public.service_fee_terms for select to authenticated
  using (public.is_admin() or employee_id = auth.uid());
create policy service_fee_terms_admin_insert on public.service_fee_terms for insert to authenticated
  with check (public.is_admin() and created_by = auth.uid());
create policy service_month_targets_select on public.service_month_targets for select to authenticated
  using (public.is_admin() or employee_id = auth.uid());
create policy service_month_targets_admin_insert on public.service_month_targets for insert to authenticated
  with check (public.is_admin() and created_by = auth.uid());

-- The period split at month starts and at each effective_from inside it. Each segment carries the
-- latest terms on or before its start (null = before the first terms) and that term's full-month target.
create function public.service_segments(p_employee uuid, p_start date, p_end date)
returns table (seg_start date, seg_end date, seg_days int, month_days int, term_id uuid,
               month_target numeric, target_missing boolean)
language sql stable set search_path = ''
as $$
  with b as (
    select p_start as d
    union
    select t.effective_from from public.service_fee_terms t
     where t.employee_id = p_employee and t.effective_from > p_start and t.effective_from <= p_end
    union
    select m::date from generate_series(date_trunc('month', p_start::timestamp) + interval '1 month',
                                        p_end::timestamp, interval '1 month') m
  ), s as (
    select d as seg_start, coalesce(lead(d) over (order by d) - 1, p_end) as seg_end,
           date_trunc('month', d::timestamp)::date as month
      from b
  )
  select s.seg_start, s.seg_end, s.seg_end - s.seg_start + 1,
         (s.month + interval '1 month')::date - s.month,
         t.id,
         case t.target_basis
           when 'fixed' then t.monthly_target_hours
           when 'calendar' then t.weekly_target_hours
             * (select count(*) from generate_series(s.month::timestamp, (s.month + interval '1 month - 1 day'), interval '1 day') x
                 where extract(isodow from x) < 6) / 5
           when 'agreed' then mt.target_hours
         end,
         coalesce(t.target_basis = 'agreed' and mt.target_hours is null, false)
    from s
    left join lateral (select * from public.service_fee_terms t
                        where t.employee_id = p_employee and t.effective_from <= s.seg_start
                        order by t.effective_from desc limit 1) t on true
    left join public.service_month_targets mt on mt.employee_id = p_employee and mt.month = s.month;
$$;
revoke execute on function public.service_segments(uuid, date, date) from public, anon, authenticated, service_role;

-- A contractor's hours and fee for [p_start, p_end] (inclusive work_dates). Invoices freeze this output.
-- Numeric values are JSON strings so clients never parse money as floats. Availability is never read.
create function public.service_statement(p_employee uuid, p_start date, p_end date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_currencies int;
  v_currency text;
  v_missing boolean;
  v_cap numeric;  -- base minutes for the whole period; null = uncapped
begin
  if not (public.is_admin() or auth.uid() = p_employee) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'invalid_period' using errcode = '22023';
  end if;

  select count(distinct t.currency), min(t.currency), coalesce(bool_or(s.target_missing), false)
    into v_currencies, v_currency, v_missing
    from public.service_segments(p_employee, p_start, p_end) s
    join public.service_fee_terms t on t.id = s.term_id;
  if v_currencies > 1 then
    raise exception 'currency_change_mid_period' using errcode = '22023';
  end if;

  -- Ruling: one cap for the period = each month's pro-rated target, summed, divided once per month;
  -- a segment without a target leaves the whole period uncapped.
  select case when bool_and(ok) then sum(x) end into v_cap
    from (select bool_and(s.month_target is not null) as ok,
                 sum(s.month_target * 60 * s.seg_days) / min(s.month_days) as x
            from public.service_segments(p_employee, p_start, p_end) s
           where s.term_id is not null
           group by date_trunc('month', s.seg_start::timestamp)) m;

  return (
    with segs as (
      select * from public.service_segments(p_employee, p_start, p_end)
    ), days as (
      select d.work_date, d.status, v.net_min, v.break_min
        from public.attendance_days d
        left join public.attendance_day_versions v on v.id = d.current_version_id
       where d.employee_id = p_employee and d.work_date between p_start and p_end
    ), paid as (
      -- Approved minutes on covered days, consumed in date order: the first v_cap are base.
      select s.seg_start, coalesce(dd.net_min, 0) as m,
             sum(coalesce(dd.net_min, 0)) over (order by dd.work_date) - coalesce(dd.net_min, 0) as before
        from days dd join segs s on dd.work_date between s.seg_start and s.seg_end
       where dd.status = 'approved' and s.term_id is not null
    ), split as (
      select seg_start,
             sum(case when v_cap is null then m else greatest(0, least(m, v_cap - before)) end) as base_min,
             sum(m) as all_min
        from paid group by seg_start
    ), seg as (
      select s.seg_start, s.seg_end, s.seg_days, s.month_days, s.month_target as mt, t.*,
             coalesce(sp.base_min, 0) as base_min, coalesce(sp.all_min, 0) - coalesce(sp.base_min, 0) as add_min,
             to_char(s.seg_start, 'YYYY-MM-DD') || ' to ' || to_char(s.seg_end, 'YYYY-MM-DD') as span
        from segs s
        join public.service_fee_terms t on t.id = s.term_id
        left join split sp on sp.seg_start = s.seg_start
       where not v_missing
    ), priced as (
      select seg_start, 0 as ord, 'base' as kind, id, base_min as mins,
             case method when 'proportional_monthly' then 'Proportional monthly service fee, '
                         when 'fixed_monthly' then 'Fixed monthly service fee, '
                         else 'Hourly service fee, ' end || span as description,
             case method when 'proportional_monthly' then monthly_fee / mt
                         when 'hourly' then hourly_rate end as rate,
             case method when 'proportional_monthly' then round(base_min * monthly_fee / (60 * mt), 2)
                         when 'fixed_monthly' then round(monthly_fee * seg_days / month_days, 2)
                         else round(base_min * hourly_rate / 60, 2) end as amount
        from seg
      union all
      select seg_start, 1, 'additional', id, add_min,
             'Additional hours (' || replace(additional_hours_policy::text, '_', ' ') || '), ' || span,
             case additional_hours_policy
               when 'standard_rate' then case method when 'hourly' then hourly_rate else monthly_fee / mt end
               when 'separate_rate' then additional_rate end,
             case additional_hours_policy
               when 'standard_rate' then case method when 'hourly' then round(add_min * hourly_rate / 60, 2)
                                                     else round(add_min * monthly_fee / (60 * mt), 2) end
               when 'separate_rate' then round(add_min * additional_rate / 60, 2)
               else 0 end
        from seg
       where add_min > 0
    )
    select jsonb_build_object(
      'period', jsonb_build_object('start', p_start, 'end', p_end),
      'currency', v_currency,
      'terms', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', t.id, 'effective_from', t.effective_from, 'method', t.method,
                 'monthly_fee', t.monthly_fee::text, 'hourly_rate', t.hourly_rate::text, 'currency', t.currency,
                 'weekly_target_hours', t.weekly_target_hours::text, 'monthly_target_hours', t.monthly_target_hours::text,
                 'target_basis', t.target_basis, 'additional_hours_policy', t.additional_hours_policy,
                 'additional_rate', t.additional_rate::text, 'reimbursements_allowed', t.reimbursements_allowed,
                 'payment_frequency', t.payment_frequency, 'payment_terms_days', t.payment_terms_days,
                 'agreement_id', t.agreement_id) order by t.effective_from)
          from public.service_fee_terms t where t.id in (select term_id from segs)), '[]'),
      'target_hours', (v_cap / 60)::numeric(12,4)::text,
      'minutes', (select jsonb_build_object(
                    'recorded', coalesce(sum(net_min), 0),
                    'approved', coalesce(sum(net_min) filter (where status = 'approved'), 0),
                    'pending', coalesce(sum(net_min) filter (where status in ('in_progress', 'pending_review', 'incomplete')), 0),
                    'disputed', coalesce(sum(net_min) filter (where status in ('rejected', 'correction_requested')), 0),
                    'breaks', coalesce(sum(break_min), 0)) from days),
      'approved_hours', (select coalesce(sum(net_min) filter (where status = 'approved'), 0) / 60.0 from days)::numeric(12,4)::text,
      'additional_hours', (select coalesce(sum(add_min), 0) / 60.0 from seg)::numeric(12,4)::text,
      'days', coalesce((select jsonb_agg(jsonb_build_object('work_date', work_date, 'status', status,
                                                           'net_min', net_min, 'break_min', break_min) order by work_date)
                          from days), '[]'),
      'exceptions', coalesce((select jsonb_agg(jsonb_build_object('work_date', work_date, 'status', status) order by work_date)
                                from days where status <> 'approved'), '[]'),
      'lines', coalesce((select jsonb_agg(jsonb_build_object(
                                  'kind', kind, 'term_id', id, 'description', description,
                                  'hours', (mins / 60.0)::numeric(12,4)::text,
                                  'rate', rate::numeric(12,4)::text,
                                  'amount', amount::numeric(14,2)::text) order by seg_start, ord)
                           from priced), '[]'),
      'total', (select coalesce(sum(amount), 0) from priced)::numeric(14,2)::text,
      'warnings', to_jsonb(array_remove(array[
        case when exists (select 1 from days dd join segs s on dd.work_date between s.seg_start and s.seg_end
                           where s.term_id is null) then 'no_terms' end,
        case when v_missing then 'target_missing' end,
        case when exists (select 1 from priced p join public.service_fee_terms t on t.id = p.id
                           where p.kind = 'additional' and t.additional_hours_policy = 'requires_approval')
             then 'additional_hours_need_approval' end
      ], null))
    )
  );
end;
$$;
revoke execute on function public.service_statement(uuid, date, date) from public, anon;
grant execute on function public.service_statement(uuid, date, date) to authenticated, service_role;

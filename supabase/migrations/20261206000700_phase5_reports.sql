-- Phase 5 Task 8: finance reports (admin only, one currency per row, never summed across currencies) and retention flags.

-- The Australian financial year (1 July – 30 June) a date falls in ends on this date.
create function public.au_fy_end(p_date date)
returns date
language sql immutable set search_path = ''
as $$
  select make_date(extract(year from p_date)::int + case when extract(month from p_date) >= 7 then 1 else 0 end, 6, 30);
$$;

-- Invoices whose billing period ends in the range (drafts and cancelled invoices are not spend).
create function public.report_invoices(p_from date, p_to date)
returns table (invoice_id uuid, number text, employee_code text, contractor text, kind text, status text, period_start date,
               period_end date, due_date date, currency char(3), total text, adjustments text, amount_due text, paid text, outstanding text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
    select i.id, i.number, e.employee_code, u.full_name, i.kind::text, i.status::text, i.period_start, i.period_end, i.due_date, i.currency,
           i.total::numeric(14,2)::text,
           (public.invoice_amount_due(i.id) - i.total)::numeric(14,2)::text,
           public.invoice_amount_due(i.id)::numeric(14,2)::text,
           (public.invoice_amount_due(i.id) - public.invoice_outstanding(i.id))::numeric(14,2)::text,
           public.invoice_outstanding(i.id)::numeric(14,2)::text
      from public.invoices i
      join public.employees e on e.id = i.employee_id
      join public.app_users u on u.id = i.employee_id
     where i.status not in ('draft', 'cancelled') and i.period_end between p_from and p_to
     order by i.currency, i.period_end, i.number;
end;
$$;

create function public.report_payments(p_from date, p_to date)
returns table (payment_id uuid, confirmation_no text, paid_on date, invoice_number text, employee_code text, contractor text, method text,
               currency char(3), amount_sent text, amount_received text, recipient_currency char(3), aud_debited text, fx_rate text,
               fees text, fee_currency char(3), transaction_ref text, verification text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
    select p.id, p.confirmation_no, p.paid_on, i.number, e.employee_code, u.full_name, p.method::text, p.currency,
           p.amount_sent::text, p.amount_received::text, p.recipient_currency, p.aud_debited::text, p.fx_rate::text,
           p.fees::text, p.fee_currency, p.transaction_ref, p.verification::text
      from public.payments p
      join public.invoices i on i.id = p.invoice_id
      join public.employees e on e.id = i.employee_id
      join public.app_users u on u.id = i.employee_id
     where p.paid_on between p_from and p_to
     order by p.currency, p.paid_on, p.confirmation_no;
end;
$$;

-- Per contractor and month: approved hours, contracted fee and statement total. A live (non-cancelled) standard
-- invoice supplies its frozen snapshot; otherwise the statement is computed now.
create function public.report_service_hours(p_from date, p_to date)
returns table (employee_code text, contractor text, month date, currency char(3), approved_hours text, contracted_fee text,
               hourly_rate text, statement_total text, source text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  r record;
  v_s jsonb;
  v_src text;
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  for r in
    select e.id, e.employee_code, u.full_name, m::date as month
      from public.employees e
      join public.app_users u on u.id = e.id
      cross join generate_series(date_trunc('month', p_from::timestamp), p_to::timestamp, interval '1 month') m
     where e.engagement_type = 'contractor' and exists (select 1 from public.service_fee_terms t where t.employee_id = e.id)
     order by e.employee_code, m
  loop
    select i.statement_snapshot, 'invoice' into v_s, v_src
      from public.invoices i
     where i.employee_id = r.id and i.period_start = r.month and i.kind = 'standard' and i.status not in ('draft', 'cancelled');
    if not found then
      v_src := 'live';
      begin
        v_s := public.service_statement(r.id, r.month, (r.month + interval '1 month - 1 day')::date);
      exception when others then
        v_s := null; -- e.g. a currency change inside the month: reported as no figures rather than failing the report
      end;
    end if;
    continue when v_s is null or v_s ->> 'currency' is null;
    employee_code := r.employee_code; contractor := r.full_name; month := r.month;
    currency := v_s ->> 'currency';
    approved_hours := v_s ->> 'approved_hours';
    contracted_fee := v_s -> 'terms' -> -1 ->> 'monthly_fee';
    hourly_rate := v_s -> 'terms' -> -1 ->> 'hourly_rate';
    statement_total := v_s ->> 'total';
    source := v_src;
    return next;
  end loop;
end;
$$;

-- Invoices still owing at p_to (p_from is accepted for a uniform signature): amount due and payments as of that date.
create function public.report_outstanding(p_from date, p_to date)
returns table (invoice_id uuid, number text, employee_code text, contractor text, period_end date, due_date date, currency char(3),
               amount_due text, paid text, outstanding text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
    select x.id, x.number, x.employee_code, x.full_name, x.period_end, x.due_date, x.currency,
           x.due::numeric(14,2)::text, x.paid::numeric(14,2)::text, (x.due - x.paid)::numeric(14,2)::text
      from (select i.id, i.number, e.employee_code, u.full_name, i.period_end, i.due_date, i.currency,
                   i.total + coalesce((select sum(a.amount) from public.invoice_adjustments a
                                        where a.invoice_id = i.id and a.created_at::date <= p_to), 0) as due,
                   coalesce((select sum(p.amount_sent) from public.payments p where p.invoice_id = i.id and p.paid_on <= p_to), 0) as paid
              from public.invoices i
              join public.employees e on e.id = i.employee_id
              join public.app_users u on u.id = i.employee_id
             where i.status not in ('draft', 'cancelled') and i.submitted_at::date <= p_to) x
     where x.due - x.paid > 0
     order by x.currency, x.due_date, x.number;
end;
$$;

-- Payments that debited AUD: AUD expenditure is only ever the sum of aud_debited, never of foreign amounts.
create function public.report_aud_expenditure(p_from date, p_to date)
returns table (payment_id uuid, confirmation_no text, paid_on date, employee_code text, contractor text, currency char(3),
               amount_sent text, aud_debited text, fees text, fee_currency char(3), implied_rate text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
    select p.id, p.confirmation_no, p.paid_on, e.employee_code, u.full_name, p.currency, p.amount_sent::text, p.aud_debited::text,
           p.fees::text, p.fee_currency, round(p.amount_sent / p.aud_debited, 8)::text
      from public.payments p
      join public.invoices i on i.id = p.invoice_id
      join public.employees e on e.id = i.employee_id
      join public.app_users u on u.id = i.employee_id
     where p.aud_debited is not null and p.paid_on between p_from and p_to
     order by p.paid_on, p.confirmation_no;
end;
$$;

-- Page totals, one row per currency: invoiced (amount due of invoices in range) vs paid (payments in range) vs outstanding at p_to.
create function public.report_totals(p_from date, p_to date)
returns table (currency char(3), invoiced text, paid text, outstanding text, aud_debited text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
    with inv as (select r.currency, sum(r.amount_due::numeric) as s from public.report_invoices(p_from, p_to) r group by r.currency),
         pay as (select r.currency, sum(r.amount_sent::numeric) as s, sum(r.aud_debited::numeric) as aud
                   from public.report_payments(p_from, p_to) r group by r.currency),
         out as (select r.currency, sum(r.outstanding::numeric) as s from public.report_outstanding(p_from, p_to) r group by r.currency),
         cur as (select inv.currency from inv union select pay.currency from pay union select out.currency from out)
    select c.currency, coalesce(inv.s, 0)::numeric(14,2)::text, coalesce(pay.s, 0)::numeric(14,2)::text,
           coalesce(out.s, 0)::numeric(14,2)::text, coalesce(pay.aud, 0)::numeric(14,2)::text
      from cur c
      left join inv on inv.currency = c.currency
      left join pay on pay.currency = c.currency
      left join out on out.currency = c.currency
     order by c.currency;
end;
$$;

revoke execute on function public.report_invoices(date, date), public.report_payments(date, date), public.report_service_hours(date, date),
  public.report_outstanding(date, date), public.report_aud_expenditure(date, date), public.report_totals(date, date) from public, anon;
grant execute on function public.report_invoices(date, date), public.report_payments(date, date), public.report_service_hours(date, date),
  public.report_outstanding(date, date), public.report_aud_expenditure(date, date), public.report_totals(date, date) to authenticated;
grant execute on function public.au_fy_end(date) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Retention: policies, and a view of records past their period. Deletion is never automatic.
-- ---------------------------------------------------------------------------
create table public.retention_policies (
  record_type text primary key,
  years int check (years is null or years > 0),
  legal_hold boolean not null default false,
  notes text,
  -- Financial records are kept at least 5 years.
  check (years is null or years >= 5 or record_type not in ('invoices', 'payments', 'service_statements', 'transfer_receipts'))
);
insert into public.retention_policies (record_type, years, notes) values
  ('invoices', 5, 'Service invoices'), ('payments', 5, 'Payment records and confirmations'),
  ('service_statements', 5, 'Service-hours statements'), ('transfer_receipts', 5, 'Transfer evidence'),
  ('agreements', null, 'Kept indefinitely'), ('ip_contributions', null, 'Kept indefinitely'),
  ('compliance_evidence', 7, 'Compliance evidence');
create trigger audit_row_change after insert or update or delete on public.retention_policies
  for each row execute function public.audit_row_change();
alter table public.retention_policies enable row level security;
revoke all on public.retention_policies from public, anon, authenticated, service_role;
grant select on public.retention_policies to authenticated, service_role;
create policy retention_policies_select on public.retention_policies for select to authenticated using (public.is_admin());

-- Age runs from the end of the AU financial year of the record date. Admin only (the view runs as its owner).
create view public.retention_flags as
  select r.record_type, r.record_id, r.record_date, (public.au_fy_end(r.record_date) + make_interval(years => p.years))::date as retain_until
    from (
      select 'invoices'::text as record_type, i.id as record_id, i.period_end as record_date
        from public.invoices i where i.status not in ('draft')
      union all select 'payments', pm.id, pm.paid_on from public.payments pm
      union all select case d.type when 'service_statement' then 'service_statements'
                                   when 'transfer_receipt' then 'transfer_receipts' else 'compliance_evidence' end,
                       d.id, d.created_at::date
                  from public.employee_documents d where d.type in ('service_statement', 'transfer_receipt', 'compliance_evidence')
    ) r
    join public.retention_policies p on p.record_type = r.record_type
   where p.years is not null and not p.legal_hold and public.is_admin()
     and public.au_fy_end(r.record_date) + make_interval(years => p.years) < current_date;
revoke all on public.retention_flags from public, anon, authenticated, service_role;
grant select on public.retention_flags to authenticated, service_role;

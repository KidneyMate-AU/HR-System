begin;
select plan(51);

-- Contractors, one per scenario, so effective-dated terms never overlap between tests.
select tests.create_user('p5fa@t.test', 'employee', 'active', 'P5FA') as a \gset
select tests.create_user('p5fb@t.test', 'employee', 'active', 'P5FB') as b \gset
select tests.create_user('p5fc@t.test', 'employee', 'active', 'P5FC') as c \gset
select tests.create_user('p5fd@t.test', 'employee', 'active', 'P5FD') as d \gset
select tests.create_user('p5fe@t.test', 'employee', 'active', 'P5FE') as e \gset
select tests.create_user('p5ff@t.test', 'employee', 'active', 'P5FF') as f \gset
select tests.create_user('p5fg@t.test', 'employee', 'active', 'P5FG') as g \gset
select tests.create_user('p5fh@t.test', 'employee', 'active', 'P5FH') as h \gset
select tests.create_user('p5fadm@t.test', 'admin', 'active', 'P5FAdmin') as adm \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
insert into public.employees (id, employee_code, job_title, department_id, start_date, engagement_type)
select u, 'TSTF' || n, 'Dev', dp.id, '2025-01-01', 'contractor'
  from public.departments dp,
       (values (:'a'::uuid, 1), (:'b'::uuid, 2), (:'c'::uuid, 3), (:'d'::uuid, 4),
               (:'e'::uuid, 5), (:'f'::uuid, 6), (:'g'::uuid, 7), (:'h'::uuid, 8)) v(u, n)
 where lower(dp.name) = 'development';

-- One evaluated day: the day row points at its current version.
create function pg_temp.day(p_emp uuid, p_date date, p_status public.attendance_day_status, p_net int, p_break int default 30)
returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.attendance_days (employee_id, work_date, status, needs_evaluation) values (p_emp, p_date, p_status, false);
  insert into public.attendance_day_versions (employee_id, work_date, net_min, break_min, status)
  values (p_emp, p_date, p_net, p_break, p_status) returning id into v;
  update public.attendance_days set current_version_id = v where employee_id = p_emp and work_date = p_date;
end $$;
-- Approved minutes spread from p_from at 480 a day, the remainder on the last day.
create function pg_temp.fill(p_emp uuid, p_from date, p_min int)
returns void language plpgsql as $$
declare i int := 0;
begin
  while p_min > 0 loop
    perform pg_temp.day(p_emp, p_from + i, 'approved', least(480, p_min));
    p_min := p_min - 480; i := i + 1;
  end loop;
end $$;

-- C§10 fixtures: BDT 25,000 / 160 h, proportional.
insert into public.service_fee_terms (employee_id, effective_from, method, monthly_fee, currency, monthly_target_hours, target_basis, reason)
values (:'a', '2026-01-01', 'proportional_monthly', 25000, 'BDT', 160, 'fixed', 'Initial contract terms'),
       (:'b', '2026-01-01', 'fixed_monthly', 25000, 'BDT', 160, 'fixed', 'Initial contract terms'),
       (:'c', '2026-01-01', 'proportional_monthly', 25000, 'BDT', 160, 'fixed', 'Initial contract terms'),
       (:'c', '2026-12-16', 'proportional_monthly', 30000, 'BDT', 160, 'fixed', 'Rate variation from the 16th'),
       (:'g', '2026-01-01', 'proportional_monthly', 25000, 'BDT', 160, 'agreed', 'Agreed monthly targets'),
       (:'h', '2026-01-01', 'proportional_monthly', 25000, 'BDT', 160, 'fixed', 'Initial contract terms'),
       (:'h', '2026-12-16', 'proportional_monthly', 2500, 'AUD', 160, 'fixed', 'Moved to AUD billing');
insert into public.service_fee_terms (employee_id, effective_from, method, monthly_fee, currency, weekly_target_hours, target_basis, reason)
values (:'f', '2026-01-01', 'proportional_monthly', 25000, 'BDT', 40, 'calendar', 'Calendar target terms');
insert into public.service_fee_terms (employee_id, effective_from, method, hourly_rate, currency, target_basis, reason)
values (:'d', '2026-01-01', 'hourly', 200, 'BDT', 'fixed', 'Hourly contract terms');
insert into public.service_fee_terms (employee_id, effective_from, method, monthly_fee, currency, monthly_target_hours, target_basis,
                                      additional_hours_policy, additional_rate, reason)
values (:'e', '2026-01-01', 'proportional_monthly', 25000, 'BDT', 160, 'fixed', 'standard_rate', null, 'Policy: standard'),
       (:'e', '2026-02-01', 'proportional_monthly', 25000, 'BDT', 160, 'fixed', 'separate_rate', 200, 'Policy: separate'),
       (:'e', '2026-03-01', 'proportional_monthly', 25000, 'BDT', 160, 'fixed', 'included', null, 'Policy: included'),
       (:'e', '2026-04-01', 'proportional_monthly', 25000, 'BDT', 160, 'fixed', 'requires_approval', null, 'Policy: approval');
insert into public.service_month_targets (employee_id, month, target_hours, reason)
values (:'g', '2026-11-01', 100, 'Agreed for November');

select pg_temp.fill(:'a', '2026-09-01', 160 * 60);
select pg_temp.fill(:'a', '2026-10-01', 150 * 60);
select pg_temp.fill(:'a', '2026-11-01', 120 * 60);
select pg_temp.day(:'a', '2026-08-03', 'approved', 480);
select pg_temp.day(:'a', '2026-08-04', 'pending_review', 300);
select pg_temp.day(:'a', '2026-08-05', 'rejected', 200);
-- Overnight 23:00–02:00 shift: evaluated onto its work_date, the last day of December.
select pg_temp.day(:'a', '2026-12-31', 'approved', 180, 0);
select pg_temp.day(:'a', '2025-12-15', 'approved', 480);
select pg_temp.fill(:'b', '2026-09-01', 120 * 60);
select pg_temp.fill(:'c', '2026-12-01', 80 * 60);
select pg_temp.fill(:'c', '2026-12-16', 80 * 60);
select pg_temp.fill(:'d', '2026-12-01', 130 * 60);
select pg_temp.fill(:'e', '2026-01-01', 170 * 60);
select pg_temp.fill(:'e', '2026-02-01', 170 * 60);
select pg_temp.fill(:'e', '2026-03-01', 170 * 60);
select pg_temp.fill(:'e', '2026-04-01', 170 * 60);
select pg_temp.day(:'g', '2026-12-01', 'approved', 480);
select pg_temp.day(:'g', '2026-11-02', 'approved', 480);
select pg_temp.day(:'h', '2026-12-01', 'approved', 480);
select pg_temp.day(:'h', '2026-12-20', 'approved', 480);

-- Table guards (as the owner, so only constraints and triggers apply).
select throws_ok(format($q$insert into public.service_fee_terms (employee_id, effective_from, method, currency, monthly_target_hours, target_basis, reason)
  values (%L, '2027-01-01', 'proportional_monthly', 'BDT', 160, 'fixed', 'No fee given')$q$, :'a'), '23514', null, 'proportional terms need a monthly fee');
select throws_ok(format($q$insert into public.service_fee_terms (employee_id, effective_from, method, monthly_fee, currency, target_basis, reason)
  values (%L, '2027-01-01', 'proportional_monthly', 25000, 'BDT', 'fixed', 'No target given')$q$, :'a'), '23514', null, 'proportional terms need a monthly target');
select throws_ok(format($q$insert into public.service_fee_terms (employee_id, effective_from, method, hourly_rate, currency, target_basis, additional_hours_policy, reason)
  values (%L, '2027-01-01', 'hourly', 200, 'BDT', 'fixed', 'separate_rate', 'No additional rate')$q$, :'a'), '23514', null, 'separate_rate needs an additional rate');
select throws_ok(format($q$update public.service_fee_terms set monthly_fee = 1 where employee_id = %L$q$, :'a'), '55000', null, 'terms are insert-only (trigger)');
select throws_ok(format($q$delete from public.service_month_targets where employee_id = %L$q$, :'g'), '55000', null, 'month targets are insert-only (trigger)');

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select is((select count(*)::int from public.service_fee_terms where employee_id = :'c'), 2, 'an admin reads terms');
select throws_ok(format($q$update public.service_fee_terms set monthly_fee = 1 where employee_id = %L$q$, :'a'), '42501', null, 'an admin has no update grant');

select public.service_statement(:'a', '2026-09-01', '2026-09-30') as a160 \gset
select public.service_statement(:'a', '2026-10-01', '2026-10-31') as a150 \gset
select public.service_statement(:'a', '2026-11-01', '2026-11-30') as a120 \gset
select public.service_statement(:'b', '2026-09-01', '2026-09-30') as b120 \gset
select public.service_statement(:'a', '2026-09-01', '2026-09-15') as ahalf \gset
select public.service_statement(:'c', '2026-12-01', '2026-12-31') as cmid \gset
select public.service_statement(:'d', '2026-12-01', '2026-12-31') as dhourly \gset
select public.service_statement(:'e', '2026-01-01', '2026-01-31') as estd \gset
select public.service_statement(:'e', '2026-02-01', '2026-02-28') as esep \gset
select public.service_statement(:'e', '2026-03-01', '2026-03-31') as einc \gset
select public.service_statement(:'e', '2026-04-01', '2026-04-30') as eapr \gset
select public.service_statement(:'a', '2026-08-01', '2026-08-31') as aaug \gset
select public.service_statement(:'f', '2026-12-01', '2026-12-31') as fcal \gset
select public.service_statement(:'g', '2026-12-01', '2026-12-31') as gmiss \gset
select public.service_statement(:'g', '2026-11-01', '2026-11-30') as gnov \gset
select public.service_statement(:'a', '2026-12-01', '2026-12-31') as adec \gset
select public.service_statement(:'a', '2027-01-01', '2027-01-31') as ajan \gset
select public.service_statement(:'a', '2025-12-01', '2025-12-31') as anot \gset

-- C§10 pinned values.
select is(:'a160'::jsonb #>> '{lines,0,rate}', '156.2500', 'hourly equivalent is 156.25');
select is(:'a160'::jsonb ->> 'total', '25000.00', '160 h = 25,000.00');
select is(:'a150'::jsonb ->> 'total', '23437.50', '150 h = 23,437.50');
select is(:'a120'::jsonb ->> 'total', '18750.00', '120 h = 18,750.00');
select is(:'b120'::jsonb ->> 'total', '25000.00', 'fixed monthly fee with 120 h = 25,000.00');
select is(:'b120'::jsonb #>> '{lines,0,hours}', '120.0000', 'the fixed line carries the hours');
select is(:'a160'::jsonb ->> 'target_hours', '160.0000', 'full-month target');
select is(jsonb_array_length(:'a160'::jsonb -> 'lines'), 1, 'one base line, no additional line at exactly the target');
select is(:'a160'::jsonb ->> 'currency', 'BDT', 'currency comes from the terms');

-- Partial period pro-rates the target; the rate stays on the full-month target.
select is(:'ahalf'::jsonb ->> 'target_hours', '80.0000', 'Sep 1–15 target = 160 × 15/30');
select is(:'ahalf'::jsonb #>> '{lines,0,amount}', '12500.00', 'base 80 h at 156.25');
select is(:'ahalf'::jsonb #>> '{lines,1,amount}', '6250.00', 'the other 40 h are additional at the standard rate');

-- Mid-month rate change.
select is(jsonb_path_query_array(:'cmid'::jsonb, '$.lines[*].amount'), '["12500.00","15000.00"]'::jsonb, 'mid-month change: 12,500.00 + 15,000.00');
select is(:'cmid'::jsonb ->> 'total', '27500.00', 'total is the sum of lines');
select isnt(:'cmid'::jsonb #>> '{lines,0,term_id}', :'cmid'::jsonb #>> '{lines,1,term_id}', 'each segment names its own terms');
select is(jsonb_array_length(:'cmid'::jsonb -> 'terms'), 2, 'both terms are listed');

-- Hourly.
select is(:'dhourly'::jsonb ->> 'total', '26000.00', 'BDT 200/h × 130 h = 26,000.00');

-- Additional-hours policies at 170 h.
select is(:'estd'::jsonb ->> 'additional_hours', '10.0000', '170 h on a 160 h target gives 10 additional hours');
select is(:'estd'::jsonb #>> '{lines,1,amount}', '1562.50', 'standard_rate = 1,562.50');
select is(:'estd'::jsonb #>> '{lines,1,kind}', 'additional', 'the second line is additional');
select is(:'esep'::jsonb #>> '{lines,1,amount}', '2000.00', 'separate_rate at 200 = 2,000.00');
select is(:'einc'::jsonb #>> '{lines,1,amount}', '0.00', 'included = 0 with the line present');
select is(:'eapr'::jsonb #>> '{lines,1,amount}', '0.00', 'requires_approval = 0');
select ok(:'eapr'::jsonb -> 'warnings' ? 'additional_hours_need_approval', 'requires_approval warns');
select is(:'estd'::jsonb -> 'warnings', '[]'::jsonb, 'no warnings for a clean month');

-- Pending and disputed days.
select is(:'aaug'::jsonb -> 'minutes', '{"recorded":980,"approved":480,"pending":300,"disputed":200,"breaks":90}'::jsonb, 'minutes split by status');
select is(jsonb_path_query_array(:'aaug'::jsonb, '$.exceptions[*].status'), '["pending_review","rejected"]'::jsonb, 'non-approved days are exceptions');
select is(:'aaug'::jsonb ->> 'total', '1250.00', 'only approved minutes are paid');
select is(jsonb_array_length(:'aaug'::jsonb -> 'days'), 3, 'every recorded day is listed');

-- Target bases.
select is(:'fcal'::jsonb ->> 'target_hours', '184.0000', 'calendar target for 2026-12 = 40 × 23/5');
select ok(:'gmiss'::jsonb -> 'warnings' ? 'target_missing', 'agreed basis without a month target warns');
select is(:'gmiss'::jsonb -> 'lines', '[]'::jsonb, 'and produces no lines');
select is(:'gnov'::jsonb ->> 'target_hours', '100.0000', 'agreed basis uses the month target');

-- Overnight shift belongs to its work_date month.
select is((:'adec'::jsonb #>> '{minutes,approved}')::int, 180, 'the 23:00–02:00 shift on Dec 31 counts in December');
select is((:'ajan'::jsonb #>> '{minutes,approved}')::int, 0, 'and not in January');

-- Days before the first terms.
select ok(:'anot'::jsonb -> 'warnings' ? 'no_terms', 'a day before the first terms warns');
select is(:'anot'::jsonb ->> 'total', '0.00', 'and adds no amount');

select throws_ok(format($q$select public.service_statement(%L, '2026-12-01', '2026-12-31')$q$, :'h'), '22023', 'currency_change_mid_period', 'mixed currencies raise');
select tests.clear_authentication();

-- Approved availability never changes the target.
insert into public.availability_submissions (id, employee_id, period_start, period_end, entry_tz, status, reviewed_at)
values ('0b5f0000-0000-4000-8000-000000000001', :'f', '2026-12-01', '2026-12-14', 'Asia/Dhaka', 'approved', now());
insert into public.availability_windows (submission_id, work_date, unavailable)
select '0b5f0000-0000-4000-8000-000000000001', d::date, true from generate_series('2026-12-01'::date, '2026-12-14', '1 day') d;
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select is(public.service_statement(:'f', '2026-12-01', '2026-12-31') ->> 'target_hours', '184.0000', 'approved availability leaves the target unchanged');
select tests.clear_authentication();

-- Isolation.
select tests.authenticate_as(:'b'::uuid);
select throws_ok(format($q$select public.service_statement(%L, '2026-09-01', '2026-09-30')$q$, :'a'), '42501', null, 'another contractor is refused');
select is((select count(*)::int from public.service_fee_terms where employee_id = :'a'), 0, 'a contractor cannot read another''s terms');
select tests.clear_authentication();
select tests.authenticate_as(:'a'::uuid);
select is(public.service_statement(:'a', '2026-09-01', '2026-09-30') ->> 'total', '25000.00', 'a contractor reads their own statement');
select is((select count(*)::int from public.service_fee_terms), 1, 'a contractor reads only their own terms');
select throws_ok(format($q$insert into public.service_fee_terms (employee_id, effective_from, method, monthly_fee, currency, monthly_target_hours, target_basis, reason)
  values (%L, '2027-01-01', 'proportional_monthly', 99999, 'BDT', 160, 'fixed', 'Self raise')$q$, :'a'), '42501', null, 'a contractor cannot write terms');
select tests.clear_authentication();

select * from finish();
rollback;

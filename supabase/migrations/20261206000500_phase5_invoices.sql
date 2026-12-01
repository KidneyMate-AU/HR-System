-- Phase 5 Task 6: payment requests, frozen Service Invoices and admin review.
-- Money stays numeric in SQL; status changes only inside the functions that set app.invoice_transition.

create type public.invoice_status as enum
  ('draft', 'submitted', 'under_review', 'changes_requested', 'approved_for_payment', 'partially_paid', 'paid', 'cancelled');
create type public.invoice_kind as enum ('standard', 'supplementary');
create type public.invoice_source as enum ('generated', 'external');
create type public.invoice_line_kind as enum ('base', 'additional', 'reimbursement');
create type public.invoice_review_action as enum ('start_review', 'request_changes', 'approve', 'dispute_line', 'cancel');

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  kind public.invoice_kind not null default 'standard',
  source public.invoice_source not null default 'generated',
  period_start date not null,
  period_end date not null,
  number text unique,
  status public.invoice_status not null default 'draft',
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  total numeric(14,2) not null check (total >= 0),
  due_date date,
  statement_snapshot jsonb not null,
  entity_snapshot jsonb,
  contractor_snapshot jsonb,
  agreement_version_id uuid not null references public.offer_letter_versions (id),
  document_version_id uuid references public.employee_document_versions (id),
  statement_document_version_id uuid references public.employee_document_versions (id),
  external_number text check (external_number is null or length(btrim(external_number)) between 1 and 60),
  confirmed_at timestamptz,
  submitted_at timestamptz,
  supersedes_id uuid references public.invoices (id),
  idempotency_key uuid not null unique,
  created_by uuid default auth.uid() references public.app_users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Billing periods are calendar months only.
  check (extract(day from period_start) = 1
         and period_end = (date_trunc('month', period_start::timestamp) + interval '1 month - 1 day')::date),
  check (status = 'draft' or (number is not null and confirmed_at is not null and submitted_at is not null
                              and due_date is not null and entity_snapshot is not null and contractor_snapshot is not null)),
  check ((source = 'external') = (external_number is not null))
);
create unique index invoices_one_live on public.invoices (employee_id, period_start, period_end, kind) where status <> 'cancelled';
create index invoices_status_idx on public.invoices (status, due_date);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id),
  position int not null check (position >= 1),
  kind public.invoice_line_kind not null,
  description text not null check (length(btrim(description)) between 1 and 300),
  hours numeric(12,4),
  rate numeric(12,4),
  amount numeric(14,2) not null check (amount >= 0 and (kind <> 'reimbursement' or amount > 0)),
  receipt_document_version_id uuid references public.employee_document_versions (id),
  unique (invoice_id, position)
);

create table public.invoice_adjustments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id),
  amount numeric(14,2) not null check (amount <> 0),
  reason text not null check (length(btrim(reason)) between 5 and 500),
  recorded_by uuid not null default auth.uid() references public.app_users (id),
  created_at timestamptz not null default now()
);
create index invoice_adjustments_invoice_idx on public.invoice_adjustments (invoice_id);

create table public.invoice_events (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id),
  from_status public.invoice_status,
  to_status public.invoice_status not null,
  line_id uuid references public.invoice_lines (id),
  note text check (note is null or length(note) <= 1000),
  actor_id uuid references public.app_users (id),
  created_at timestamptz not null default now()
);
create index invoice_events_invoice_idx on public.invoice_events (invoice_id, created_at);

create table public.invoice_sequences (
  employee_id uuid not null references public.employees (id),
  year_month char(7) not null check (year_month ~ '^\d{4}-\d{2}$'),
  last int not null check (last >= 1),
  primary key (employee_id, year_month)
);

-- ---------------------------------------------------------------------------
-- Freeze: after draft only status, updated_at and a first PDF link may change.
-- ---------------------------------------------------------------------------
create function public.guard_invoice_frozen()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_free constant text[] := array['status', 'updated_at', 'document_version_id', 'statement_document_version_id'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'A submitted invoice cannot be deleted.' using errcode = '55000';
    end if;
    return old;
  end if;
  if new.status is distinct from old.status
     and coalesce(current_setting('app.invoice_transition', true), '') <> 'on' then
    raise exception 'Invoice status changes only through review or payment.' using errcode = '55000';
  end if;
  if old.status <> 'draft'
     and ((to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free)
          or (old.document_version_id is not null and new.document_version_id is distinct from old.document_version_id)
          or (old.statement_document_version_id is not null
              and new.statement_document_version_id is distinct from old.statement_document_version_id)) then
    raise exception 'A submitted invoice cannot be changed.' using errcode = '55000';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_invoice_frozen() from public, anon, authenticated, service_role;
create trigger guard_invoice_frozen before update or delete on public.invoices
  for each row execute function public.guard_invoice_frozen();
create trigger set_updated_at before update on public.invoices
  for each row execute function public.set_updated_at();

-- Lines are insert-only once their invoice has left draft.
create function public.guard_invoice_line_frozen()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if exists (select 1 from public.invoices i where i.id = old.invoice_id and i.status <> 'draft') then
    raise exception 'Lines of a submitted invoice cannot be changed.' using errcode = '55000';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke execute on function public.guard_invoice_line_frozen() from public, anon, authenticated, service_role;
create trigger guard_invoice_line_frozen before update or delete on public.invoice_lines
  for each row execute function public.guard_invoice_line_frozen();

create trigger insert_only before update or delete on public.invoice_adjustments
  for each row execute function public.forbid_change();
create trigger insert_only before update or delete on public.invoice_events
  for each row execute function public.forbid_change();

create trigger audit_row_change after insert or update or delete on public.invoices
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.invoice_lines
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.invoice_adjustments
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.invoice_events
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.invoice_sequences
  for each row execute function public.audit_row_change('employee_id');

-- ---------------------------------------------------------------------------
-- RLS: a contractor reads their own invoices (drafts included); admins never see drafts.
-- Every write goes through the functions below; service_role may only link PDFs.
-- ---------------------------------------------------------------------------
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.invoice_adjustments enable row level security;
alter table public.invoice_events enable row level security;
alter table public.invoice_sequences enable row level security;
revoke all on public.invoices, public.invoice_lines, public.invoice_adjustments, public.invoice_events,
  public.invoice_sequences from public, anon, authenticated, service_role;
grant select on public.invoices, public.invoice_lines, public.invoice_adjustments, public.invoice_events
  to authenticated, service_role;
grant update (document_version_id, statement_document_version_id) on public.invoices to service_role;

create policy invoices_select on public.invoices for select to authenticated
  using ((employee_id = auth.uid() and public.is_active_user()) or (public.is_admin() and status <> 'draft'));
create policy invoice_lines_select on public.invoice_lines for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id));
create policy invoice_adjustments_select on public.invoice_adjustments for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id));
create policy invoice_events_select on public.invoice_events for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id));

-- ---------------------------------------------------------------------------
-- Numbers: {contractorCode} {YYYY} {MM} {seq:N}; any other token stays literal.
-- Mirrored by renderInvoiceNumber() in lib/finance/invoices.ts (shared fixtures).
-- ---------------------------------------------------------------------------
create function public.render_invoice_number(p_pattern text, p_code text, p_period_end date, p_seq int)
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_out text := replace(replace(replace(p_pattern, '{contractorCode}', p_code),
                                '{YYYY}', to_char(p_period_end, 'YYYY')), '{MM}', to_char(p_period_end, 'MM'));
  v_width text;
begin
  for v_width in select (regexp_matches(v_out, '\{seq:(\d{1,2})\}', 'g'))[1] loop
    -- lpad would truncate a sequence longer than the width.
    v_out := replace(v_out, '{seq:' || v_width || '}',
                     case when length(p_seq::text) >= v_width::int then p_seq::text else lpad(p_seq::text, v_width::int, '0') end);
  end loop;
  return v_out;
end;
$$;

create function public.next_invoice_number(p_employee uuid, p_period_end date)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_seq int;
begin
  insert into public.invoice_sequences (employee_id, year_month, last)
  values (p_employee, to_char(p_period_end, 'YYYY-MM'), 1)
  on conflict (employee_id, year_month) do update set last = public.invoice_sequences.last + 1
  returning last into v_seq;
  return public.render_invoice_number(
    (select invoice_number_pattern from public.org_settings where id),
    (select employee_code from public.employees where id = p_employee), p_period_end, v_seq);
end;
$$;

create function public.invoice_amount_due(p_invoice uuid)
returns numeric
language sql stable set search_path = ''
as $$
  select i.total + coalesce((select sum(a.amount) from public.invoice_adjustments a where a.invoice_id = i.id), 0)
    from public.invoices i where i.id = p_invoice;
$$;

-- Task 7 replaces this with the amount due minus payments sent.
create function public.invoice_outstanding(p_invoice uuid)
returns numeric
language sql stable set search_path = ''
as $$
  select public.invoice_amount_due(p_invoice);
$$;

-- Computed fields for PostgREST reads (select=amount_due,outstanding): decimal strings, never floats.
create function public.amount_due(public.invoices)
returns text
language sql stable set search_path = ''
as $$
  select public.invoice_amount_due($1.id)::numeric(14,2)::text;
$$;
create function public.outstanding(public.invoices)
returns text
language sql stable set search_path = ''
as $$
  select public.invoice_outstanding($1.id)::numeric(14,2)::text;
$$;

-- Internal: the reasons a contractor can't invoice a period right now (55000), shared by prepare and submit.
create function public.invoice_request_check(p_employee uuid, p_start date, p_end date)
returns uuid  -- the accepted agreement version
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org public.org_settings;
  v_opens date;
  v_agreement uuid;
begin
  if p_start is null or p_end is null or extract(day from p_start) <> 1
     or p_end <> (date_trunc('month', p_start::timestamp) + interval '1 month - 1 day')::date then
    raise exception 'The billing period must be one full calendar month.' using errcode = '55000';
  end if;
  select * into v_org from public.org_settings where id;
  v_opens := p_end - v_org.invoice_request_opens_days_before;
  if (now() at time zone v_org.reporting_tz)::date < v_opens then
    raise exception 'Payment requests for this month open on %.', to_char(v_opens, 'YYYY-MM-DD') using errcode = '55000';
  end if;
  if coalesce(cardinality(public.entity_issue_blockers()), 0) > 0 then
    raise exception 'Payment requests are unavailable until the company''s legal entity details are complete.' using errcode = '55000';
  end if;
  select o.responded_version_id into v_agreement
    from public.offer_letters o
   where o.employee_id = p_employee and o.status = 'accepted' and o.agreement_type <> 'offer_letter'
   order by o.responded_at desc limit 1;
  if v_agreement is null then
    raise exception 'You need an accepted service agreement before requesting payment.' using errcode = '55000';
  end if;
  return v_agreement;
end;
$$;
revoke execute on function public.invoice_request_check(uuid, date, date) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- prepare_invoice: the contractor's draft for a month (created or replaced).
-- ---------------------------------------------------------------------------
create function public.prepare_invoice(p_period_start date, p_period_end date, p_kind public.invoice_kind,
                                       p_reimbursements jsonb default '[]', p_idempotency uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_keyed public.invoices;
  v_old public.invoices;
  v_draft public.invoices;
  v_agreement uuid;
  v_s jsonb;
  v_id uuid;
  v_pos int := 0;
  v_r jsonb;
  v_amount numeric;
  v_receipt uuid;
  v_now record;
  v_billed record;
  v_reimb jsonb := coalesce(p_reimbursements, '[]'::jsonb);
begin
  if v_me is null or not public.is_active_user()
     or not exists (select 1 from public.employees e where e.id = v_me and e.engagement_type = 'contractor') then
    raise exception 'Only contractors can request payment.' using errcode = '42501';
  end if;
  if p_idempotency is null or p_kind is null then
    raise exception 'kind and idempotency key are required' using errcode = '22004';
  end if;

  -- A retry with the same key: a submitted invoice is returned as is; a draft is refreshed below.
  select * into v_keyed from public.invoices where idempotency_key = p_idempotency;
  if found then
    if v_keyed.employee_id <> v_me then
      raise exception 'Not allowed.' using errcode = '42501';
    end if;
    if v_keyed.status <> 'draft' then
      return v_keyed.id;
    end if;
    if v_keyed.period_start is distinct from p_period_start or v_keyed.kind <> p_kind then
      raise exception 'Reload the page and try again.' using errcode = '22023';
    end if;
  end if;

  v_agreement := public.invoice_request_check(v_me, p_period_start, p_period_end);
  v_s := public.service_statement(v_me, p_period_start, p_period_end);
  if v_s -> 'warnings' ? 'target_missing' or v_s -> 'warnings' ? 'no_terms' or v_s ->> 'currency' is null then
    raise exception 'This month''s statement is incomplete (no fee terms or no agreed target). Ask an administrator to fix it first.'
      using errcode = '55000';
  end if;

  select * into v_old from public.invoices
   where employee_id = v_me and period_start = p_period_start and kind = p_kind and status not in ('draft', 'cancelled')
   for update;
  if found and v_old.status <> 'changes_requested' then
    raise exception '%', case p_kind when 'standard' then 'An invoice for this month has already been submitted.'
                                     else 'A supplementary invoice for this month has already been submitted.' end
      using errcode = '55000';
  end if;
  if p_kind = 'supplementary' and not exists (
       select 1 from public.invoices where employee_id = v_me and period_start = p_period_start and kind = 'standard'
          and status not in ('draft', 'cancelled', 'changes_requested')) then
    raise exception 'Submit the invoice for this month before a supplementary invoice.' using errcode = '55000';
  end if;

  -- Reimbursements: at most 10, each described, positive, with an optional receipt of the caller's own.
  if jsonb_typeof(v_reimb) <> 'array' or jsonb_array_length(v_reimb) > 10 then
    raise exception 'Add at most 10 reimbursements.' using errcode = '22023';
  end if;
  if jsonb_array_length(v_reimb) > 0 and exists (
       select 1 from jsonb_array_elements(v_s -> 'terms') t where not (t ->> 'reimbursements_allowed')::boolean) then
    raise exception 'Your service terms don''t allow reimbursements.' using errcode = '55000';
  end if;

  -- Resubmission after changes were requested: the old invoice is cancelled and superseded.
  if v_old.id is not null then
    perform set_config('app.invoice_transition', 'on', true);
    update public.invoices set status = 'cancelled' where id = v_old.id;
    perform set_config('app.invoice_transition', '', true);
    insert into public.invoice_events (invoice_id, from_status, to_status, note, actor_id)
    values (v_old.id, v_old.status, 'cancelled', 'Replaced by a resubmitted invoice.', v_me);
  end if;

  select * into v_draft from public.invoices
   where employee_id = v_me and period_start = p_period_start and kind = p_kind and status = 'draft'
   for update;
  if found then
    v_id := v_draft.id;
    delete from public.invoice_lines where invoice_id = v_id;
    update public.invoices
       set idempotency_key = p_idempotency, statement_snapshot = v_s, currency = v_s ->> 'currency', total = 0,
           agreement_version_id = v_agreement, supersedes_id = coalesce(v_old.id, supersedes_id)
     where id = v_id;
  else
    begin
      insert into public.invoices (employee_id, kind, period_start, period_end, currency, total, statement_snapshot,
                                   agreement_version_id, supersedes_id, idempotency_key, created_by)
      values (v_me, p_kind, p_period_start, p_period_end, v_s ->> 'currency', 0, v_s, v_agreement, v_old.id, p_idempotency, v_me)
      returning id into v_id;
    exception when unique_violation then
      -- A concurrent call with the same key won the race.
      select id into v_id from public.invoices where idempotency_key = p_idempotency and employee_id = v_me;
      if v_id is null then raise; end if;
      return v_id;
    end;
  end if;

  if p_kind = 'standard' then
    insert into public.invoice_lines (invoice_id, position, kind, description, hours, rate, amount)
    select v_id, o, (l ->> 'kind')::public.invoice_line_kind, l ->> 'description',
           (l ->> 'hours')::numeric, (l ->> 'rate')::numeric, (l ->> 'amount')::numeric
      from jsonb_array_elements(v_s -> 'lines') with ordinality x(l, o);
    v_pos := jsonb_array_length(v_s -> 'lines');
  else
    -- Only what live invoices for the month don't already cover.
    select coalesce(sum((l ->> 'hours')::numeric) filter (where l ->> 'kind' = 'base'), 0) as bh,
           coalesce(sum((l ->> 'amount')::numeric) filter (where l ->> 'kind' = 'base'), 0) as ba,
           coalesce(sum((l ->> 'hours')::numeric) filter (where l ->> 'kind' = 'additional'), 0) as ah,
           coalesce(sum((l ->> 'amount')::numeric) filter (where l ->> 'kind' = 'additional'), 0) as aa
      into v_now from jsonb_array_elements(v_s -> 'lines') l;
    select coalesce(sum(il.hours) filter (where il.kind = 'base'), 0) as bh,
           coalesce(sum(il.amount) filter (where il.kind = 'base'), 0) as ba,
           coalesce(sum(il.hours) filter (where il.kind = 'additional'), 0) as ah,
           coalesce(sum(il.amount) filter (where il.kind = 'additional'), 0) as aa
      into v_billed
      from public.invoice_lines il join public.invoices i on i.id = il.invoice_id
     where i.employee_id = v_me and i.period_start = p_period_start and i.status not in ('draft', 'cancelled');
    if v_now.bh < v_billed.bh or v_now.ba < v_billed.ba or v_now.ah < v_billed.ah or v_now.aa < v_billed.aa then
      raise exception 'Approved hours for this month went down after it was invoiced. Ask an administrator.' using errcode = '55000';
    end if;
    if (v_now.bh + v_now.ah) - (v_billed.bh + v_billed.ah) <= 0 or (v_now.ba + v_now.aa) - (v_billed.ba + v_billed.aa) <= 0 then
      raise exception 'There are no newly approved hours to invoice.' using errcode = '55000';
    end if;
    if v_now.bh > v_billed.bh or v_now.ba > v_billed.ba then
      v_pos := v_pos + 1;
      insert into public.invoice_lines (invoice_id, position, kind, description, hours, amount)
      values (v_id, v_pos, 'base', 'Newly approved service hours, ' || p_period_start || ' to ' || p_period_end,
              v_now.bh - v_billed.bh, v_now.ba - v_billed.ba);
    end if;
    if v_now.ah > v_billed.ah or v_now.aa > v_billed.aa then
      v_pos := v_pos + 1;
      insert into public.invoice_lines (invoice_id, position, kind, description, hours, amount)
      values (v_id, v_pos, 'additional', 'Newly approved additional hours, ' || p_period_start || ' to ' || p_period_end,
              v_now.ah - v_billed.ah, v_now.aa - v_billed.aa);
    end if;
  end if;

  for v_r in select * from jsonb_array_elements(v_reimb) loop
    if jsonb_typeof(v_r) <> 'object' or length(btrim(coalesce(v_r ->> 'description', ''))) not between 1 and 200
       or coalesce(v_r ->> 'amount', '') !~ '^\d{1,12}(\.\d{1,2})?$' then
      raise exception 'Each reimbursement needs a description and an amount.' using errcode = '22023';
    end if;
    v_amount := (v_r ->> 'amount')::numeric;
    if v_amount <= 0 then
      raise exception 'Reimbursement amounts must be more than zero.' using errcode = '22023';
    end if;
    v_receipt := nullif(v_r ->> 'receipt_version_id', '')::uuid;
    if v_receipt is not null and not exists (
         select 1 from public.employee_document_versions dv join public.employee_documents d on d.id = dv.document_id
          where dv.id = v_receipt and d.employee_id = v_me and d.type = 'reimbursement_receipt') then
      raise exception 'That receipt isn''t one of your uploads.' using errcode = '22023';
    end if;
    v_pos := v_pos + 1;
    insert into public.invoice_lines (invoice_id, position, kind, description, amount, receipt_document_version_id)
    values (v_id, v_pos, 'reimbursement', btrim(v_r ->> 'description'), v_amount, v_receipt);
  end loop;

  update public.invoices set total = (select coalesce(sum(amount), 0) from public.invoice_lines where invoice_id = v_id)
   where id = v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- submit_invoice: re-checks the hours, freezes the snapshots and assigns the number.
-- ---------------------------------------------------------------------------
create function public.submit_invoice(p_invoice uuid, p_statement_total numeric, p_external_number text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_s jsonb;
  v_org public.org_settings;
  v_today date;
  v_terms int;
  v_number text;
  v_ext text := nullif(btrim(p_external_number), '');
begin
  select * into v_inv from public.invoices where id = p_invoice for update;
  if not found or v_inv.employee_id is distinct from auth.uid() or not public.is_active_user() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if v_inv.status <> 'draft' then
    return v_inv.number;  -- a double submit returns the number already given
  end if;
  if v_ext is not null and length(v_ext) > 60 then
    raise exception 'Invoice numbers can be at most 60 characters.' using errcode = '22023';
  end if;

  perform public.invoice_request_check(v_inv.employee_id, v_inv.period_start, v_inv.period_end);
  v_s := public.service_statement(v_inv.employee_id, v_inv.period_start, v_inv.period_end);
  if p_statement_total is null or (v_s ->> 'total')::numeric <> p_statement_total
     or (v_inv.statement_snapshot ->> 'total')::numeric <> p_statement_total
     or v_s -> 'lines' is distinct from v_inv.statement_snapshot -> 'lines' then
    raise exception 'Your hours changed — review the preview again.' using errcode = '40001';
  end if;

  select * into v_org from public.org_settings where id;
  v_today := (now() at time zone v_org.reporting_tz)::date;
  select (t ->> 'payment_terms_days')::int into v_terms
    from jsonb_array_elements(v_s -> 'terms') t order by t ->> 'effective_from' desc limit 1;
  v_terms := coalesce(v_terms, v_org.default_payment_terms_days);
  v_number := public.next_invoice_number(v_inv.employee_id, v_inv.period_end);

  perform set_config('app.invoice_transition', 'on', true);
  update public.invoices i
     set status = 'submitted', number = v_number, statement_snapshot = v_s,
         source = case when v_ext is null then 'generated'::public.invoice_source else 'external' end,
         external_number = v_ext, confirmed_at = now(), submitted_at = now(), due_date = v_today + v_terms,
         entity_snapshot = jsonb_build_object(
           'trading_name', v_org.org_name, 'legal_name', v_org.legal_name, 'abn', v_org.abn, 'acn', v_org.acn,
           'registered_address', v_org.company_address, 'registered_country', v_org.registered_country,
           'billing_email', v_org.billing_email),
         contractor_snapshot = (
           select jsonb_build_object(
             'employee_code', e.employee_code, 'full_name', u.full_name, 'legal_name', e.legal_name,
             'business_name', e.business_name, 'business_status', e.business_status,
             'address', array_remove(array[e.address_line1, e.address_line2,
                          nullif(concat_ws(' ', e.city, e.state_region, e.postcode), ''), e.country], null),
             'tax_residency', e.tax_residency, 'tax_identifiers', e.tax_identifiers,
             'service_title', e.service_title, 'agreement_reference', e.agreement_reference,
             'agreement', jsonb_build_object('title', coalesce(o.title, o.agreement_type::text), 'version_no', v.version_no,
                                             'checksum', v.checksum),
             'bank_last4', b.last4, 'issue_date', v_today, 'payment_terms_days', v_terms)
             from public.employees e
             join public.app_users u on u.id = e.id
             join public.offer_letter_versions v on v.id = i.agreement_version_id
             join public.offer_letters o on o.id = v.offer_id
             left join public.bank_details b on b.employee_id = e.id
            where e.id = i.employee_id)
   where i.id = p_invoice;
  perform set_config('app.invoice_transition', '', true);
  insert into public.invoice_events (invoice_id, from_status, to_status, actor_id)
  values (p_invoice, 'draft', 'submitted', auth.uid());
  return v_number;
end;
$$;

-- ---------------------------------------------------------------------------
-- review_invoice: admin transitions; dispute_line only records an event.
-- ---------------------------------------------------------------------------
create function public.review_invoice(p_invoice uuid, p_action public.invoice_review_action,
                                      p_note text default null, p_line uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_note text := nullif(btrim(p_note), '');
  v_to public.invoice_status;
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  select * into v_inv from public.invoices where id = p_invoice for update;
  if not found or v_inv.status = 'draft' then
    raise exception 'Invoice not found.' using errcode = 'P0002';
  end if;
  if p_action is null then
    raise exception 'action is required' using errcode = '22004';
  end if;
  if p_action in ('request_changes', 'dispute_line') and (v_note is null or length(v_note) < 5) then
    raise exception 'Give a reason of at least 5 characters.' using errcode = '22023';
  end if;
  if length(v_note) > 1000 then
    raise exception 'Notes can be at most 1,000 characters.' using errcode = '22023';
  end if;

  if p_action = 'dispute_line' then
    if v_inv.status not in ('submitted', 'under_review') then
      raise exception 'Lines can only be disputed while the invoice is being reviewed.' using errcode = '55000';
    end if;
    if not exists (select 1 from public.invoice_lines where id = p_line and invoice_id = p_invoice) then
      raise exception 'Choose a line of this invoice.' using errcode = '22023';
    end if;
    insert into public.invoice_events (invoice_id, from_status, to_status, line_id, note, actor_id)
    values (p_invoice, v_inv.status, v_inv.status, p_line, v_note, auth.uid());
    return;
  end if;

  v_to := case p_action when 'start_review' then 'under_review' when 'request_changes' then 'changes_requested'
                        when 'approve' then 'approved_for_payment' else 'cancelled' end;
  if not (v_inv.status = 'submitted' or (v_inv.status = 'under_review' and p_action <> 'start_review')) then
    raise exception 'An invoice that is % can''t be moved to %.',
      replace(v_inv.status::text, '_', ' '), replace(v_to::text, '_', ' ') using errcode = '55000';
  end if;
  perform set_config('app.invoice_transition', 'on', true);
  update public.invoices set status = v_to where id = p_invoice;
  perform set_config('app.invoice_transition', '', true);
  insert into public.invoice_events (invoice_id, from_status, to_status, note, actor_id)
  values (p_invoice, v_inv.status, v_to, v_note, auth.uid());
end;
$$;

create function public.record_invoice_adjustment(p_invoice uuid, p_amount numeric, p_reason text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  select * into v_inv from public.invoices where id = p_invoice for update;
  if not found or v_inv.status = 'draft' then
    raise exception 'Invoice not found.' using errcode = 'P0002';
  end if;
  if v_inv.status not in ('under_review', 'approved_for_payment') then
    raise exception 'Adjustments can be recorded only while under review or approved for payment.' using errcode = '55000';
  end if;
  if p_amount is null or p_amount = 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter a non-zero amount with at most 2 decimals.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 5 and 500 then
    raise exception 'Give a reason of 5 to 500 characters.' using errcode = '22023';
  end if;
  if public.invoice_amount_due(p_invoice) + p_amount < 0 then
    raise exception 'The adjustment would make the amount due negative.' using errcode = '22023';
  end if;
  insert into public.invoice_adjustments (invoice_id, amount, reason, recorded_by)
  values (p_invoice, p_amount, btrim(p_reason), auth.uid()) returning id into v_id;
  insert into public.invoice_events (invoice_id, from_status, to_status, note, actor_id)
  values (p_invoice, v_inv.status, v_inv.status, 'Adjustment ' || p_amount || ': ' || btrim(p_reason), auth.uid());
  return v_id;
end;
$$;

-- Admin dashboard figures per currency (never summed across currencies).
-- Task 7 fills paid_this_month from payments; invoice_outstanding() already flows through.
create function public.finance_overview()
returns table (currency char(3), pending_count int, pending_total text, approved_count int, approved_total text,
               overdue_count int, overdue_total text, outstanding_total text, paid_this_month text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone (select reporting_tz from public.org_settings where id))::date;
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  return query
    select i.currency,
           (count(*) filter (where i.status in ('submitted', 'under_review')))::int,
           coalesce(sum(i.total) filter (where i.status in ('submitted', 'under_review')), 0)::numeric(14,2)::text,
           (count(*) filter (where i.status = 'approved_for_payment'))::int,
           coalesce(sum(public.invoice_amount_due(i.id)) filter (where i.status = 'approved_for_payment'), 0)::numeric(14,2)::text,
           (count(*) filter (where i.due_date < v_today and i.status not in ('paid', 'cancelled')))::int,
           coalesce(sum(public.invoice_outstanding(i.id)) filter (where i.due_date < v_today and i.status not in ('paid', 'cancelled')), 0)::numeric(14,2)::text,
           coalesce(sum(public.invoice_outstanding(i.id)) filter (where i.status in ('approved_for_payment', 'partially_paid')), 0)::numeric(14,2)::text,
           '0.00'::text
      from public.invoices i
     where i.status not in ('draft', 'cancelled')
     group by i.currency
     order by i.currency;
end;
$$;

revoke execute on function public.render_invoice_number(text, text, date, int),
  public.next_invoice_number(uuid, date), public.invoice_amount_due(uuid), public.invoice_outstanding(uuid),
  public.prepare_invoice(date, date, public.invoice_kind, jsonb, uuid), public.submit_invoice(uuid, numeric, text),
  public.review_invoice(uuid, public.invoice_review_action, text, uuid),
  public.record_invoice_adjustment(uuid, numeric, text), public.finance_overview() from public, anon;
revoke execute on function public.next_invoice_number(uuid, date) from authenticated, service_role;
revoke execute on function public.amount_due(public.invoices), public.outstanding(public.invoices) from public, anon;
grant execute on function public.render_invoice_number(text, text, date, int), public.invoice_amount_due(uuid),
  public.invoice_outstanding(uuid), public.amount_due(public.invoices), public.outstanding(public.invoices)
  to authenticated, service_role;
grant execute on function public.prepare_invoice(date, date, public.invoice_kind, jsonb, uuid),
  public.submit_invoice(uuid, numeric, text), public.review_invoice(uuid, public.invoice_review_action, text, uuid),
  public.record_invoice_adjustment(uuid, numeric, text), public.finance_overview() to authenticated;

-- Phase 5 Task 1: contractor profile fields, encrypted banking with admin approval,
-- legal entity & billing settings, the "payment" request type.

create type public.business_status as enum ('individual', 'registered_business');
create type public.payment_method as enum ('bank_transfer', 'wise', 'other');
create type public.gst_status as enum ('unknown', 'registered', 'not_registered');

alter type public.request_type add value if not exists 'payment';

alter table public.employees
  add column legal_name text check (legal_name is null or length(btrim(legal_name)) > 0),
  add column tax_residency char(2) check (tax_residency is null or tax_residency ~ '^[A-Z]{2}$'),
  add column business_status public.business_status,
  add column business_name text check (business_name is null or length(btrim(business_name)) > 0),
  -- label -> value, entered by an admin; never generated.
  add column tax_identifiers jsonb not null default '{}'::jsonb check (jsonb_typeof(tax_identifiers) = 'object'),
  add column service_title text check (service_title is null or length(btrim(service_title)) > 0),
  add column service_scope text check (service_scope is null or length(btrim(service_scope)) > 0),
  add column agreement_reference text check (agreement_reference is null or length(btrim(agreement_reference)) > 0),
  add column preferred_payment_method public.payment_method;

alter table public.org_settings
  add column acn text,
  add column gst_status public.gst_status not null default 'unknown',
  add column registered_country char(2) check (registered_country is null or registered_country ~ '^[A-Z]{2}$'),
  add column billing_email text,
  add column reporting_currency char(3) not null default 'AUD' check (reporting_currency ~ '^[A-Z]{3}$'),
  add column default_payment_terms_days int not null default 14 check (default_payment_terms_days between 0 and 120),
  add column invoice_number_pattern text not null default 'KM-{contractorCode}-{YYYY}-{MM}-{seq:3}',
  add column invoice_request_opens_days_before int not null default 0 check (invoice_request_opens_days_before between 0 and 10);

-- ---------------------------------------------------------------------------
-- Banking: ciphertext lives only in these tables, which no client role can read.
-- ---------------------------------------------------------------------------
create table public.bank_details (
  employee_id uuid primary key references public.employees (id),
  ciphertext text not null,
  last4 text not null check (last4 ~ '^[A-Za-z0-9]{4}$'),
  approved_by uuid references public.app_users (id),
  approved_at timestamptz not null default now()
);

create table public.bank_detail_changes (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  ciphertext text not null,
  last4 text not null check (last4 ~ '^[A-Za-z0-9]{4}$'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by uuid references public.app_users (id),
  requested_at timestamptz not null default now(),
  decided_by uuid references public.app_users (id),
  decided_at timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 1000)
);
create unique index bank_detail_changes_one_pending on public.bank_detail_changes (employee_id) where status = 'pending';

alter table public.bank_details enable row level security;
alter table public.bank_detail_changes enable row level security;
revoke all on public.bank_details, public.bank_detail_changes from public, anon, authenticated;
grant all on public.bank_details, public.bank_detail_changes to service_role;

-- Same as 20261205000100, plus: banking tables never log their ciphertext.
create or replace function public.audit_row_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_id_col text := coalesce(tg_argv[0], 'id');
  v_strip text[] := case tg_table_name when 'employees' then array['onboarding_draft']
                                       when 'integration_credentials' then array['ciphertext']
                                       when 'bank_details' then array['ciphertext']
                                       when 'bank_detail_changes' then array['ciphertext']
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

create trigger audit_row_change after insert or update or delete on public.bank_details
  for each row execute function public.audit_row_change('employee_id');
create trigger audit_row_change after insert or update or delete on public.bank_detail_changes
  for each row execute function public.audit_row_change();

-- What a contractor sees of their own banking: last4, dates, status. Never ciphertext.
create function public.my_bank_details()
returns table (last4 text, approved_at timestamptz, pending_last4 text, pending_requested_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select b.last4, b.approved_at, c.last4, c.requested_at
    from (select 1) one
    left join public.bank_details b on b.employee_id = auth.uid()
    left join public.bank_detail_changes c on c.employee_id = auth.uid() and c.status = 'pending'
   where public.is_active_user();
$$;

create function public.bank_details_masked(p_employee uuid)
returns table (last4 text, approved_at timestamptz, approved_by uuid,
               pending_id uuid, pending_last4 text, pending_requested_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  return query
    select b.last4, b.approved_at, b.approved_by, c.id, c.last4, c.requested_at
      from (select 1) one
      left join public.bank_details b on b.employee_id = p_employee
      left join public.bank_detail_changes c on c.employee_id = p_employee and c.status = 'pending';
end;
$$;

create function public.decide_bank_change(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.bank_detail_changes;
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  select * into v_row from public.bank_detail_changes where id = p_id for update;
  if not found then
    raise exception 'Change not found.' using errcode = 'P0002';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'This change was already decided.' using errcode = '55000';
  end if;
  update public.bank_detail_changes
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = p_id;
  if p_approve then
    insert into public.bank_details (employee_id, ciphertext, last4, approved_by, approved_at)
    values (v_row.employee_id, v_row.ciphertext, v_row.last4, auth.uid(), now())
    on conflict (employee_id) do update
      set ciphertext = excluded.ciphertext, last4 = excluded.last4,
          approved_by = excluded.approved_by, approved_at = excluded.approved_at;
  end if;
end;
$$;

-- Labels of required legal-entity fields that are still blank. ABN and ACN are never required.
create function public.entity_issue_blockers()
returns text[]
language sql stable security definer set search_path = ''
as $$
  select array_remove(array[
    case when coalesce(btrim(legal_name), '') = '' then 'Legal name' end,
    case when coalesce(btrim(company_address), '') = '' then 'Registered address' end,
    case when registered_country is null then 'Registered country' end,
    case when coalesce(btrim(signatory_name), '') = '' then 'Signatory name' end
  ], null)
  from public.org_settings where id;
$$;

revoke execute on function public.my_bank_details(), public.bank_details_masked(uuid),
  public.decide_bank_change(uuid, boolean, text), public.entity_issue_blockers() from public, anon;
grant execute on function public.my_bank_details(), public.bank_details_masked(uuid),
  public.decide_bank_change(uuid, boolean, text), public.entity_issue_blockers() to authenticated, service_role;

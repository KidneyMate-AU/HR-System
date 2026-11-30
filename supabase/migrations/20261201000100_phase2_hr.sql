-- Phase 2 HR management: employee profile and employment fields, single-use auth tokens,
-- private documents with versions, offer letters with versions, email templates,
-- self-service RPCs and private storage buckets.
--
-- Default privileges are revoked since 20261130000200, so every table and function here
-- is granted explicitly. Every new table enables RLS in this file.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.employment_type as enum ('full_time', 'part_time', 'casual', 'contractor', 'intern');
create type public.compensation_period as enum ('hourly', 'monthly', 'annual');
create type public.document_type as enum (
  'resume', 'offer_letter', 'employment_agreement', 'contractor_agreement', 'nda', 'identification', 'other');
create type public.offer_status as enum ('draft', 'issued', 'accepted', 'declined');
create type public.token_kind as enum ('activation', 'password_reset');

-- ---------------------------------------------------------------------------
-- Existing tables: new columns
-- ---------------------------------------------------------------------------
alter table public.app_users
  add column status_before_suspension public.account_status;

alter table public.employees
  -- Personal
  add column preferred_name text,
  add column phone text,
  add column date_of_birth date,
  -- Address
  add column address_line1 text,
  add column address_line2 text,
  add column city text,
  add column state_region text,
  add column postcode text,
  add column country text constraint employees_country_check check (country ~ '^[A-Z]{2}$'),
  -- Links and photo
  add column linkedin_url text constraint employees_linkedin_url_check check (linkedin_url ~ '^https?://'),
  add column portfolio_url text constraint employees_portfolio_url_check check (portfolio_url ~ '^https?://'),
  add column avatar_path text,
  -- Employment
  add column employment_type public.employment_type,
  add column end_date date,
  add column weekly_hours numeric(5, 2) check (weekly_hours between 0 and 168),
  add column probation_months int check (probation_months between 0 and 24),
  -- Compensation
  add column compensation_amount numeric(12, 2) check (compensation_amount >= 0),
  add column compensation_currency char(3) not null default 'AUD' check (compensation_currency ~ '^[A-Z]{3}$'),
  add column compensation_period public.compensation_period,
  -- Onboarding
  add column onboarding_submitted_at timestamptz,
  add column onboarding_correction_note text,
  add column onboarding_draft jsonb not null default '{}';

-- ---------------------------------------------------------------------------
-- New tables
-- ---------------------------------------------------------------------------
-- Activation and admin-issued password-reset tokens. Only sha256(token) hex is stored.
-- Service role only: RLS on, no policies, no grants to anon or authenticated, no audit
-- trigger (token hashes are never logged).
create table public.auth_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users (id),
  kind public.token_kind not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);
create unique index auth_tokens_one_unused_per_kind on public.auth_tokens (user_id, kind) where used_at is null;

create table public.employee_documents (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  type public.document_type not null,
  title text not null check (length(title) between 1 and 120),
  visible_to_employee boolean not null default false,
  current_version_id uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index employee_documents_employee_idx on public.employee_documents (employee_id);

create table public.employee_document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.employee_documents (id),
  version_no int not null,
  storage_path text not null unique,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  uploaded_by uuid not null,
  created_at timestamptz not null default now(),
  unique (document_id, version_no)
);

alter table public.employee_documents
  add constraint employee_documents_current_version_id_fkey
  foreign key (current_version_id) references public.employee_document_versions (id)
  deferrable initially deferred;

create table public.offer_letter_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  body_md text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index offer_letter_templates_one_default on public.offer_letter_templates (is_default) where is_default;

create table public.offer_letters (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  status public.offer_status not null default 'draft',
  draft_body_md text not null,
  current_version_id uuid,
  responded_version_id uuid,
  responded_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index offer_letters_employee_idx on public.offer_letters (employee_id);

create table public.offer_letter_versions (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.offer_letters (id),
  version_no int not null,
  body_md text not null,
  document_version_id uuid not null references public.employee_document_versions (id),
  issued_by uuid not null,
  issued_at timestamptz not null default now(),
  unique (offer_id, version_no)
);

alter table public.offer_letters
  add constraint offer_letters_current_version_id_fkey
  foreign key (current_version_id) references public.offer_letter_versions (id)
  deferrable initially deferred,
  add constraint offer_letters_responded_version_id_fkey
  foreign key (responded_version_id) references public.offer_letter_versions (id)
  deferrable initially deferred;

create table public.email_templates (
  key text primary key check (key in ('account_activation', 'password_reset', 'offer_letter_issued')),
  subject text not null,
  body_md text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- ---------------------------------------------------------------------------
-- Audit: tables keyed by `key` (email_templates) record it as the entity id
-- ---------------------------------------------------------------------------
create or replace function public.audit_row_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_changes jsonb;
  v_id text;
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    v_changes := jsonb_build_object('old', null, 'new', v_new);
    v_id := coalesce(v_new ->> 'id', v_new ->> 'key');
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);
    v_changes := jsonb_build_object('old', v_old, 'new', null);
    v_id := coalesce(v_old ->> 'id', v_old ->> 'key');
  else
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_id := coalesce(v_new ->> 'id', v_new ->> 'key');
    select coalesce(jsonb_object_agg(n.key, n.value), '{}'),
           coalesce(jsonb_object_agg(n.key, v_old -> n.key), '{}')
      into v_new, v_old
      from jsonb_each(to_jsonb(new)) n
     where n.key <> 'updated_at' and n.value is distinct from (v_old -> n.key);
    v_changes := jsonb_build_object('old', v_old, 'new', v_new);
  end if;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, changes)
  values (auth.uid(), tg_op, tg_table_name, v_id, v_changes);
  return null;
end;
$$;
-- create or replace keeps the existing ACL; restate it (trigger use needs no grant).
revoke execute on function public.audit_row_change() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Private helpers (not exposed through the API: no schema usage, no EXECUTE grants)
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

-- Applies a whitelisted profile patch to one employees row. Called only from the
-- security-definer RPCs below, which have already identified and checked the caller.
--   * keys outside the whitelist raise 22023 "field not editable";
--   * values must be JSON strings or null; strings are trimmed and '' becomes null;
--   * URLs must match ^https?://, country ^[A-Z]{2}$, date_of_birth YYYY-MM-DD.
create function private.apply_profile_patch(p_user uuid, p jsonb)
returns void
language plpgsql set search_path = ''
as $$
declare
  v_allowed constant text[] := array[
    'preferred_name', 'phone', 'date_of_birth', 'address_line1', 'address_line2', 'city',
    'state_region', 'postcode', 'country', 'linkedin_url', 'portfolio_url'];
  v_key text;
  v_val jsonb;
  v_text text;
  v_clean jsonb := '{}';
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'profile update must be a JSON object' using errcode = '22023';
  end if;

  for v_key, v_val in select e.key, e.value from jsonb_each(p) e loop
    if not (v_key = any (v_allowed)) then
      raise exception 'field not editable' using errcode = '22023', detail = v_key;
    end if;

    if jsonb_typeof(v_val) = 'null' then
      v_text := null;
    elsif jsonb_typeof(v_val) = 'string' then
      v_text := nullif(btrim(v_val #>> '{}'), '');
    else
      raise exception 'invalid value' using errcode = '22023', detail = v_key;
    end if;

    if v_text is not null then
      if length(v_text) > 500 then
        raise exception 'value too long' using errcode = '22001', detail = v_key;
      end if;
      if v_key in ('linkedin_url', 'portfolio_url') and v_text !~ '^https?://' then
        raise exception 'invalid URL' using errcode = '22023', detail = v_key;
      end if;
      if v_key = 'country' and v_text !~ '^[A-Z]{2}$' then
        raise exception 'invalid country code' using errcode = '22023', detail = v_key;
      end if;
      if v_key = 'date_of_birth' then
        if v_text !~ '^\d{4}-\d{2}-\d{2}$' then
          raise exception 'invalid date' using errcode = '22023', detail = v_key;
        end if;
        begin
          perform v_text::date;
        exception when others then
          raise exception 'invalid date' using errcode = '22023', detail = v_key;
        end;
      end if;
    end if;

    v_clean := v_clean || jsonb_build_object(v_key, v_text);
  end loop;

  update public.employees e set
    preferred_name = case when v_clean ? 'preferred_name' then v_clean ->> 'preferred_name' else e.preferred_name end,
    phone          = case when v_clean ? 'phone' then v_clean ->> 'phone' else e.phone end,
    date_of_birth  = case when v_clean ? 'date_of_birth' then (v_clean ->> 'date_of_birth')::date else e.date_of_birth end,
    address_line1  = case when v_clean ? 'address_line1' then v_clean ->> 'address_line1' else e.address_line1 end,
    address_line2  = case when v_clean ? 'address_line2' then v_clean ->> 'address_line2' else e.address_line2 end,
    city           = case when v_clean ? 'city' then v_clean ->> 'city' else e.city end,
    state_region   = case when v_clean ? 'state_region' then v_clean ->> 'state_region' else e.state_region end,
    postcode       = case when v_clean ? 'postcode' then v_clean ->> 'postcode' else e.postcode end,
    country        = case when v_clean ? 'country' then v_clean ->> 'country' else e.country end,
    linkedin_url   = case when v_clean ? 'linkedin_url' then v_clean ->> 'linkedin_url' else e.linkedin_url end,
    portfolio_url  = case when v_clean ? 'portfolio_url' then v_clean ->> 'portfolio_url' else e.portfolio_url end
  where e.id = p_user;

  if not found then
    raise exception 'employee record not found' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function private.apply_profile_patch(uuid, jsonb) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Self-service RPCs (authenticated only)
-- ---------------------------------------------------------------------------
create function public.update_my_profile(p jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'account is not active' using errcode = '42501';
  end if;
  perform private.apply_profile_patch(auth.uid(), p);
end;
$$;

create function public.save_onboarding_draft(p jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_status public.account_status;
  v_submitted timestamptz;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'account is not active' using errcode = '42501';
  end if;

  select u.status, e.onboarding_submitted_at into v_status, v_submitted
    from public.app_users u join public.employees e on e.id = u.id
   where u.id = auth.uid()
   for update of e;
  if not found or v_status <> 'onboarding' or v_submitted is not null then
    raise exception 'onboarding is not open' using errcode = '42501';
  end if;

  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'onboarding draft must be a JSON object' using errcode = '22023';
  end if;
  if octet_length(p::text) > 65536 then
    raise exception 'onboarding draft is too large' using errcode = '22001';
  end if;

  update public.employees set onboarding_draft = p where id = auth.uid();
end;
$$;

create function public.submit_onboarding()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_status public.account_status;
  v_submitted timestamptz;
  v_draft jsonb;
  v_field text;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'account is not active' using errcode = '42501';
  end if;

  select u.status, e.onboarding_submitted_at, e.onboarding_draft into v_status, v_submitted, v_draft
    from public.app_users u join public.employees e on e.id = u.id
   where u.id = auth.uid()
   for update of e;
  if not found or v_status <> 'onboarding' or v_submitted is not null then
    raise exception 'onboarding is not open' using errcode = '42501';
  end if;

  foreach v_field in array array['phone', 'address_line1', 'city', 'country', 'date_of_birth'] loop
    if jsonb_typeof(v_draft -> v_field) is distinct from 'string'
       or btrim(v_draft ->> v_field) = '' then
      raise exception 'missing required field' using errcode = '23502', detail = v_field;
    end if;
  end loop;

  if not exists (
    select 1 from public.employee_documents d
     where d.employee_id = auth.uid() and d.type = 'resume' and d.current_version_id is not null
  ) then
    raise exception 'missing required field' using errcode = '23502', detail = 'resume';
  end if;

  perform private.apply_profile_patch(auth.uid(), v_draft);

  update public.employees
     set onboarding_submitted_at = now(), onboarding_correction_note = null
   where id = auth.uid();
end;
$$;

create function public.respond_to_offer(p_offer_id uuid, p_version_id uuid, p_accept boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_offer public.offer_letters%rowtype;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'account is not active' using errcode = '42501';
  end if;
  if p_offer_id is null or p_version_id is null or p_accept is null then
    raise exception 'offer, version and response are required' using errcode = '22023';
  end if;

  select * into v_offer from public.offer_letters where id = p_offer_id for update;
  if not found or v_offer.employee_id <> auth.uid() then
    raise exception 'offer not found' using errcode = '42501';
  end if;
  if v_offer.status <> 'issued' then
    raise exception 'offer is not awaiting a response' using errcode = 'P0001';
  end if;
  if v_offer.current_version_id is distinct from p_version_id then
    raise exception 'This offer has been updated. Please review the latest version.' using errcode = 'P0001';
  end if;

  update public.offer_letters
     set status = case when p_accept then 'accepted'::public.offer_status else 'declined'::public.offer_status end,
         responded_version_id = p_version_id,
         responded_at = now()
   where id = p_offer_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Service-role RPC: end every session of a user (suspension, archive)
-- ---------------------------------------------------------------------------
-- auth.refresh_tokens.user_id is varchar; deleting the sessions also cascades to their
-- refresh tokens and MFA claims, but both are deleted explicitly.
create function public.revoke_user_sessions(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_user is null then
    raise exception 'user id is required' using errcode = '22004';
  end if;
  delete from auth.refresh_tokens where user_id = p_user::text;
  delete from auth.sessions where user_id = p_user;
end;
$$;

-- Execute privileges. Supabase's per-schema default still grants service_role EXECUTE on
-- new public functions, so restate every ACL explicitly.
revoke execute on function public.update_my_profile(jsonb) from public, anon, service_role;
revoke execute on function public.save_onboarding_draft(jsonb) from public, anon, service_role;
revoke execute on function public.submit_onboarding() from public, anon, service_role;
revoke execute on function public.respond_to_offer(uuid, uuid, boolean) from public, anon, service_role;
revoke execute on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.update_my_profile(jsonb) to authenticated;
grant execute on function public.save_onboarding_draft(jsonb) to authenticated;
grant execute on function public.submit_onboarding() to authenticated;
grant execute on function public.respond_to_offer(uuid, uuid, boolean) to authenticated;
grant execute on function public.revoke_user_sessions(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create trigger set_updated_at before update on public.employee_documents
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.offer_letter_templates
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.offer_letters
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.email_templates
  for each row execute function public.set_updated_at();

-- Not on auth_tokens: token hashes are never logged.
create trigger audit_row_change after insert or update or delete on public.employee_documents
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.employee_document_versions
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.offer_letter_templates
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.offer_letters
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.offer_letter_versions
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.email_templates
  for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------------------
-- Grants (RLS below is what actually governs)
-- ---------------------------------------------------------------------------
revoke all on public.auth_tokens, public.employee_documents, public.employee_document_versions,
  public.offer_letter_templates, public.offer_letters, public.offer_letter_versions,
  public.email_templates from anon, authenticated;

grant select, insert, update on public.employee_documents to authenticated;
grant select, insert on public.employee_document_versions to authenticated;
grant select, insert, update, delete on public.offer_letter_templates to authenticated;
grant select, insert, update, delete on public.offer_letters to authenticated;
grant select, insert on public.offer_letter_versions to authenticated;
grant select, update on public.email_templates to authenticated;
-- auth_tokens: no grants to anon or authenticated (service role only).

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.auth_tokens enable row level security;
alter table public.employee_documents enable row level security;
alter table public.employee_document_versions enable row level security;
alter table public.offer_letter_templates enable row level security;
alter table public.offer_letters enable row level security;
alter table public.offer_letter_versions enable row level security;
alter table public.email_templates enable row level security;

-- auth_tokens: RLS enabled, no policies.

create policy employee_documents_select on public.employee_documents for select to authenticated
  using (public.is_admin()
    or (employee_id = auth.uid() and public.is_active_user() and visible_to_employee));
create policy employee_documents_insert on public.employee_documents for insert to authenticated
  with check (public.is_admin());
create policy employee_documents_update on public.employee_documents for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy employee_document_versions_select on public.employee_document_versions for select to authenticated
  using (public.is_admin()
    or exists (
      select 1 from public.employee_documents d
       where d.id = document_id and d.employee_id = auth.uid()
         and d.visible_to_employee and public.is_active_user()));
create policy employee_document_versions_insert on public.employee_document_versions for insert to authenticated
  with check (public.is_admin());

create policy offer_letter_templates_select on public.offer_letter_templates for select to authenticated
  using (public.is_admin());
create policy offer_letter_templates_insert on public.offer_letter_templates for insert to authenticated
  with check (public.is_admin());
create policy offer_letter_templates_update on public.offer_letter_templates for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy offer_letter_templates_delete on public.offer_letter_templates for delete to authenticated
  using (public.is_admin());

create policy offer_letters_select on public.offer_letters for select to authenticated
  using (public.is_admin()
    or (employee_id = auth.uid() and public.is_active_user() and status <> 'draft'));
create policy offer_letters_insert on public.offer_letters for insert to authenticated
  with check (public.is_admin());
create policy offer_letters_update on public.offer_letters for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy offer_letters_delete on public.offer_letters for delete to authenticated
  using (public.is_admin());

create policy offer_letter_versions_select on public.offer_letter_versions for select to authenticated
  using (public.is_admin()
    or exists (
      select 1 from public.offer_letters o
       where o.id = offer_id and o.employee_id = auth.uid()
         and o.status <> 'draft' and public.is_active_user()));
create policy offer_letter_versions_insert on public.offer_letter_versions for insert to authenticated
  with check (public.is_admin());

create policy email_templates_select on public.email_templates for select to authenticated
  using (public.is_admin());
create policy email_templates_update on public.email_templates for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- Storage buckets (private; all access via the service role and signed URLs).
-- No storage.objects policies are created for anon or authenticated.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('hr-documents', 'hr-documents', false, 10485760,
   array['application/pdf', 'image/png', 'image/jpeg',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  ('avatars', 'avatars', false, 2097152, array['image/png', 'image/jpeg'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Production data
-- ---------------------------------------------------------------------------
insert into public.email_templates (key, subject, body_md) values
  ('account_activation',
   'Activate your {{org_name}} account',
   E'Hi {{employee_name}},\n\nYour {{org_name}} staff account is ready. Activate it within {{expires_in}}:\n\n{{activation_link}}\n\nIf you weren''t expecting this, you can ignore this email.'),
  ('password_reset',
   'Reset your {{org_name}} password',
   E'Hi {{employee_name}},\n\nYour administrator has issued a password reset. Set a new password within {{expires_in}}:\n\n{{reset_link}}'),
  ('offer_letter_issued',
   'Your offer from {{org_name}}',
   E'Hi {{employee_name}},\n\nYour offer for the {{job_title}} position is attached and available in the staff portal:\n\n{{offer_link}}');

insert into public.offer_letter_templates (name, body_md, is_default) values
  ('Standard offer', $body$# Offer of Employment

{{offer_date}}

{{employee_name}}
{{employee_address}}

Dear {{employee_name}},

We are pleased to offer you the position of **{{job_title}}** in our {{department}} team at {{company_name}}.

## Key terms

- Employment type: {{employment_type}}
- Commencement date: {{commencement_date}}
- Compensation: {{compensation}}
- Working hours: {{working_hours}}
- Probation period: {{probation_period}}

{{employment_conditions}}

Please review this offer and accept it through the KidneyMate staff portal.

Yours sincerely,

{{signatory_name}}
{{signatory_title}}
{{company_name}}$body$, true);

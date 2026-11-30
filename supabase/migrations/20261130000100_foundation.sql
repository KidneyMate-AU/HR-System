-- Foundation schema: enums, core tables, RLS, security-definer helpers, audit trigger, rate limiter.
-- btree_gist and pg_cron are deferred to Phase 3.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('admin', 'employee');
create type public.account_status as enum ('invited', 'onboarding', 'active', 'suspended', 'archived');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.org_settings (
  id boolean primary key default true check (id),
  org_name text not null default 'KidneyMate',
  legal_name text,
  abn text,
  company_address text,
  company_email text,
  company_phone text,
  website text,
  signatory_name text,
  signatory_title text,
  brand_accent text not null default '#0F6E7A' check (brand_accent ~ '^#[0-9A-Fa-f]{6}$'),
  logo_path text,
  reporting_tz text not null default 'Asia/Dhaka' check (reporting_tz in ('Asia/Dhaka', 'Australia/Melbourne')),
  attendance_rules jsonb not null default '{}',
  updated_at timestamptz,
  updated_by uuid
);

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index departments_name_lower_key on public.departments (lower(name));

create table public.app_users (
  id uuid primary key references auth.users (id) on delete restrict,
  role public.user_role not null,
  username text not null,
  full_name text not null,
  status public.account_status not null default 'invited',
  display_tz text not null default 'Asia/Dhaka' check (display_tz in ('Asia/Dhaka', 'Australia/Melbourne')),
  self_password_changes_used int not null default 0,
  discord_user_id text unique,
  discord_linked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index app_users_username_lower_key on public.app_users (lower(username));

create table public.employees (
  id uuid primary key references public.app_users (id) on delete restrict,
  employee_code text not null unique,
  job_title text not null,
  department_id uuid not null references public.departments (id),
  start_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity_type text not null,
  entity_id text,
  changes jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_log_entity_idx on public.audit_log (entity_type, entity_id);

create table public.rate_limits (
  key text,
  window_start timestamptz,
  count int not null,
  primary key (key, window_start)
);

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------
create function public.current_app_user_status()
returns public.account_status
language sql stable security definer set search_path = ''
as $$
  select u.status from public.app_users u where u.id = auth.uid();
$$;

create function public.is_active_user()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.current_app_user_status() in ('onboarding', 'active'), false);
$$;

create function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select u.role = 'admin' and u.status = 'active'
       from public.app_users u where u.id = auth.uid())
    and (auth.jwt() ->> 'aal') = 'aal2',
    false);
$$;

create function public.auth_email_for_username(p_username text)
returns table (user_id uuid, email text, role public.user_role, status public.account_status)
language sql stable security definer set search_path = ''
as $$
  select u.id, a.email::text, u.role, u.status
  from public.app_users u
  join auth.users a on a.id = u.id
  where lower(u.username) = lower(btrim(p_username));
$$;

create function public.rate_limit_hit(p_key text, p_limit int, p_window_seconds int)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_window timestamptz :=
    to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_count int;
begin
  insert into public.rate_limits as r (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set count = r.count + 1
  returning r.count into v_count;
  return v_count <= p_limit;
end;
$$;

create function public.set_display_tz(p_tz text)
returns void
language sql security definer set search_path = ''
as $$
  update public.app_users set display_tz = p_tz where id = auth.uid();
$$;

create function public.set_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create function public.audit_row_change()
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
    v_id := v_new ->> 'id';
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);
    v_changes := jsonb_build_object('old', v_old, 'new', null);
    v_id := v_old ->> 'id';
  else
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    v_id := v_new ->> 'id';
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

-- Execute privileges: Postgres grants EXECUTE to PUBLIC by default.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.current_app_user_status() to authenticated, service_role;
grant execute on function public.is_active_user() to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.set_display_tz(text) to authenticated, service_role;
grant execute on function public.auth_email_for_username(text) to service_role;
grant execute on function public.rate_limit_hit(text, int, int) to service_role;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create trigger set_updated_at before update on public.org_settings
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.departments
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.app_users
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.employees
  for each row execute function public.set_updated_at();

create trigger audit_row_change after insert or update or delete on public.org_settings
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.departments
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.app_users
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.employees
  for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------------------
-- Grants (RLS below is what actually governs)
-- ---------------------------------------------------------------------------
revoke all on public.org_settings, public.departments, public.app_users, public.employees,
  public.audit_log, public.rate_limits from anon, authenticated;

grant select, update on public.org_settings to authenticated;
grant select, insert, update on public.departments, public.app_users, public.employees to authenticated;
grant select on public.audit_log to authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.org_settings enable row level security;
alter table public.departments enable row level security;
alter table public.app_users enable row level security;
alter table public.employees enable row level security;
alter table public.audit_log enable row level security;
alter table public.rate_limits enable row level security;

create policy org_settings_select on public.org_settings for select to authenticated
  using (public.is_active_user() or public.is_admin());
create policy org_settings_update on public.org_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy departments_select on public.departments for select to authenticated
  using (public.is_active_user() or public.is_admin());
create policy departments_insert on public.departments for insert to authenticated
  with check (public.is_admin());
create policy departments_update on public.departments for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy app_users_select on public.app_users for select to authenticated
  using ((id = auth.uid() and public.is_active_user()) or public.is_admin());
create policy app_users_insert on public.app_users for insert to authenticated
  with check (public.is_admin());
create policy app_users_update on public.app_users for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy employees_select on public.employees for select to authenticated
  using ((id = auth.uid() and public.is_active_user()) or public.is_admin());
create policy employees_insert on public.employees for insert to authenticated
  with check (public.is_admin());
create policy employees_update on public.employees for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy audit_log_select on public.audit_log for select to authenticated
  using (public.is_admin());
-- rate_limits: RLS enabled, no policies (service-definer function only).

-- ---------------------------------------------------------------------------
-- Production data
-- ---------------------------------------------------------------------------
insert into public.org_settings (id) values (true);
insert into public.departments (name) values
  ('Development'), ('UX Design'), ('Customer Experience'), ('Operations'), ('Management');

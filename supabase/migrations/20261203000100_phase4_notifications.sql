-- Phase 4 Task 1: in-app notifications and the email outbox.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users (id) on delete cascade,
  kind text not null,
  title text not null check (length(title) <= 160),
  link text,
  dedupe_key text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_user_latest on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant all on public.notifications to service_role;
create policy notifications_select_own on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create table public.outbound_messages (
  id uuid primary key default gen_random_uuid(),
  channel text not null default 'email' check (channel in ('email')),
  to_user uuid not null references public.app_users (id) on delete cascade,
  template_key text not null,
  payload jsonb not null default '{}'::jsonb,
  dedupe_key text not null unique,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error_code text,
  created_at timestamptz not null default now()
);
create index outbound_messages_due on public.outbound_messages (next_attempt_at) where status = 'queued';
alter table public.outbound_messages enable row level security;
revoke all on public.outbound_messages from anon, authenticated;
grant all on public.outbound_messages to service_role;

-- Dedupe is the unique key: a repeat call is a no-op and returns null.
create function public.notify(p_user uuid, p_kind text, p_title text, p_link text, p_dedupe text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.role() = 'authenticated'
     and p_user is distinct from auth.uid()
     and not exists (select 1 from public.app_users where id = p_user and role = 'admin') then
    raise exception 'not allowed to notify this user' using errcode = '42501';
  end if;
  insert into public.notifications (user_id, kind, title, link, dedupe_key)
  values (p_user, p_kind, p_title, p_link, p_dedupe)
  on conflict (user_id, dedupe_key) do nothing
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.notify(uuid, text, text, text, text) from public, anon;
grant execute on function public.notify(uuid, text, text, text, text) to authenticated, service_role;

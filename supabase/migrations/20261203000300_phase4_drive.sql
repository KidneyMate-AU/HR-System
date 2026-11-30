-- Phase 4 Task 3: encrypted Google credentials (service role only).
create table public.integration_credentials (
  provider text primary key,
  ciphertext text not null,
  -- Non-secret settings, e.g. {"folderId": "..."}.
  config jsonb not null default '{}'::jsonb,
  updated_by uuid references public.app_users (id),
  updated_at timestamptz not null default now()
);
alter table public.integration_credentials enable row level security;
revoke all on public.integration_credentials from anon, authenticated;
grant all on public.integration_credentials to service_role;

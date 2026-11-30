-- Phase 4 Task 2: work updates, revisions, attachments and Drive sync jobs.

create type public.work_update_status as enum ('pending', 'submitted', 'changes_requested', 'reviewed');
create type public.drive_status as enum ('not_configured', 'queued', 'synced', 'failed');

create table public.work_updates (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  work_date date not null,
  status public.work_update_status not null default 'pending',
  summary text not null default '' check (length(summary) <= 10000),
  links jsonb not null default '[]'::jsonb,
  submitted_at timestamptz,
  reviewed_by uuid references public.app_users (id),
  reviewed_at timestamptz,
  review_note text,
  drive_status public.drive_status not null default 'not_configured',
  drive_folder_id text,
  drive_summary_file_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, work_date)
);
create trigger set_updated_at before update on public.work_updates
  for each row execute function public.set_updated_at();

create table public.work_update_revisions (
  id uuid primary key default gen_random_uuid(),
  work_update_id uuid not null references public.work_updates (id) on delete cascade,
  summary text not null,
  links jsonb not null,
  task_ids uuid[] not null default '{}',
  created_by uuid references public.app_users (id),
  created_at timestamptz not null default now()
);
create index work_update_revisions_wu on public.work_update_revisions (work_update_id, created_at);

create table public.work_update_attachments (
  id uuid primary key default gen_random_uuid(),
  work_update_id uuid not null references public.work_updates (id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes <= 10485760),
  drive_file_id text,
  created_by uuid references public.app_users (id),
  created_at timestamptz not null default now()
);
create index work_update_attachments_wu on public.work_update_attachments (work_update_id);

-- The FK to tasks is added in Task 4's migration.
create table public.work_update_tasks (
  work_update_id uuid not null references public.work_updates (id) on delete cascade,
  task_id uuid not null,
  primary key (work_update_id, task_id)
);

create table public.drive_folders (
  path text primary key,
  folder_id text not null
);

create table public.drive_sync_jobs (
  id uuid primary key default gen_random_uuid(),
  work_update_id uuid not null unique references public.work_updates (id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'done', 'failed')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error_code text
);
create index drive_sync_jobs_due on public.drive_sync_jobs (next_attempt_at) where status = 'queued';

-- RLS: owner and admins read; all writes go through the RPCs or the service role.
alter table public.work_updates enable row level security;
alter table public.work_update_revisions enable row level security;
alter table public.work_update_attachments enable row level security;
alter table public.work_update_tasks enable row level security;
alter table public.drive_folders enable row level security;
alter table public.drive_sync_jobs enable row level security;
revoke all on public.work_updates, public.work_update_revisions, public.work_update_attachments,
  public.work_update_tasks, public.drive_folders, public.drive_sync_jobs from anon, authenticated;
grant all on public.work_updates, public.work_update_revisions, public.work_update_attachments,
  public.work_update_tasks, public.drive_folders, public.drive_sync_jobs to service_role;
grant select on public.work_updates, public.work_update_revisions, public.work_update_attachments,
  public.work_update_tasks to authenticated;

create policy work_updates_select on public.work_updates for select to authenticated
  using (public.is_admin() or (employee_id = auth.uid() and public.is_active_user()));
create policy work_update_revisions_select on public.work_update_revisions for select to authenticated
  using (exists (select 1 from public.work_updates w where w.id = work_update_id));
create policy work_update_attachments_select on public.work_update_attachments for select to authenticated
  using (exists (select 1 from public.work_updates w where w.id = work_update_id));
create policy work_update_tasks_select on public.work_update_tasks for select to authenticated
  using (exists (select 1 from public.work_updates w where w.id = work_update_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('work-update-staging', 'work-update-staging', false, 10485760,
  array['application/pdf', 'image/png', 'image/jpeg',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'text/plain', 'text/csv'])
on conflict (id) do nothing;

-- Date rule: today or yesterday in the org reporting zone, or any date on which
-- the caller has a `shifts` row. `shifts` comes from Phase 3, so it is looked up
-- at runtime and the function works with or without that phase.
create function public.save_work_update(
  p_work_date date, p_summary text, p_links jsonb, p_task_ids uuid[], p_submit boolean
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date;
  v_ok boolean;
  v_row public.work_updates;
  v_summary text := coalesce(trim(p_summary), '');
  v_links jsonb := coalesce(p_links, '[]'::jsonb);
  v_status public.work_update_status;
begin
  if v_uid is null or not public.is_active_user()
     or not exists (select 1 from public.employees where id = v_uid) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(v_links) <> 'array' then
    raise exception 'links must be an array' using errcode = '22023';
  end if;
  if length(v_summary) > 10000 then
    raise exception 'summary too long' using errcode = '22023';
  end if;

  select (now() at time zone reporting_tz)::date into v_today from public.org_settings;
  v_ok := p_work_date between v_today - 1 and v_today;
  if not v_ok and to_regclass('public.shifts') is not null then
    execute 'select exists (select 1 from public.shifts where employee_id = $1 and work_date = $2)'
      into v_ok using v_uid, p_work_date;
  end if;
  if not coalesce(v_ok, false) then
    raise exception 'no shift or recent work date' using errcode = '22023';
  end if;

  select * into v_row from public.work_updates
   where employee_id = v_uid and work_date = p_work_date for update;
  if found and v_row.status = 'reviewed' then
    raise exception 'update already reviewed' using errcode = '42501';
  end if;

  v_status := coalesce(v_row.status, 'pending');
  if v_summary = '' and not exists (
       select 1 from public.work_update_attachments where work_update_id = v_row.id) then
    v_status := 'pending';
  elsif p_submit and v_summary <> '' then
    v_status := 'submitted';
  end if;

  insert into public.work_updates as w (employee_id, work_date, status, summary, links, submitted_at)
  values (v_uid, p_work_date, v_status, v_summary, v_links,
          case when v_status = 'submitted' then now() end)
  on conflict (employee_id, work_date) do update
    set status = excluded.status, summary = excluded.summary, links = excluded.links,
        submitted_at = case when excluded.status = 'submitted' then now()
                            when excluded.status = 'pending' then null
                            else w.submitted_at end
  returning id into v_row.id;

  insert into public.work_update_revisions (work_update_id, summary, links, task_ids, created_by)
  values (v_row.id, v_summary, v_links, coalesce(p_task_ids, '{}'), v_uid);

  delete from public.work_update_tasks where work_update_id = v_row.id;
  insert into public.work_update_tasks (work_update_id, task_id)
  select v_row.id, t from unnest(coalesce(p_task_ids, '{}')) t on conflict do nothing;

  insert into public.drive_sync_jobs (work_update_id)
  values (v_row.id)
  on conflict (work_update_id) do update
    set status = 'queued', attempts = 0, next_attempt_at = now(), last_error_code = null;

  return v_row.id;
end;
$$;

create function public.review_work_update(p_id uuid, p_decision text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_decision not in ('reviewed', 'changes_requested') then
    raise exception 'invalid decision' using errcode = '22023';
  end if;
  update public.work_updates
     set status = p_decision::public.work_update_status, reviewed_by = auth.uid(),
         reviewed_at = now(), review_note = p_note
   where id = p_id and status in ('submitted', 'reviewed', 'changes_requested');
  if not found then
    raise exception 'work update not reviewable' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.save_work_update(date, text, jsonb, uuid[], boolean) from public, anon;
revoke execute on function public.review_work_update(uuid, text, text) from public, anon;
grant execute on function public.save_work_update(date, text, jsonb, uuid[], boolean) to authenticated;
grant execute on function public.review_work_update(uuid, text, text) to authenticated;

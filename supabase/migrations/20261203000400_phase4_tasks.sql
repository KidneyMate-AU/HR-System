-- Phase 4 Task 4: lightweight tasks, comments, attachments and daily reminders.

create type public.task_status as enum ('upcoming', 'todo', 'in_progress', 'blocked', 'submitted', 'completed');
create type public.task_priority as enum ('low', 'normal', 'high');

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 160),
  description text not null default '' check (length(description) <= 10000),
  assignee_employee_id uuid references public.employees (id),
  assignee_department_id uuid references public.departments (id),
  priority public.task_priority not null default 'normal',
  start_date date,
  due_date date,
  status public.task_status not null default 'todo',
  created_by uuid references public.app_users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((assignee_employee_id is null) <> (assignee_department_id is null)),
  check (due_date is null or start_date is null or due_date >= start_date)
);
create index tasks_employee on public.tasks (assignee_employee_id);
create index tasks_department on public.tasks (assignee_department_id);
create index tasks_due on public.tasks (due_date) where status not in ('submitted', 'completed');
create trigger set_updated_at before update on public.tasks
  for each row execute function public.set_updated_at();
create trigger audit_tasks after insert or update or delete on public.tasks
  for each row execute function public.audit_row_change();

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  author_id uuid not null references public.app_users (id),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index task_comments_task on public.task_comments (task_id, created_at);

create table public.task_attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes <= 10485760),
  created_by uuid references public.app_users (id),
  created_at timestamptz not null default now()
);
create index task_attachments_task on public.task_attachments (task_id);

alter table public.work_update_tasks
  add constraint work_update_tasks_task_fk foreign key (task_id) references public.tasks (id) on delete cascade;

-- The caller's current department (null for non-employees).
create function public.my_department_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select e.department_id from public.employees e where e.id = auth.uid();
$$;
revoke execute on function public.my_department_id() from public, anon;
grant execute on function public.my_department_id() to authenticated, service_role;

-- Whether the caller may see the task: admins all, active employees their own or their current department's.
create function public.can_see_task(p_task uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_admin() or exists (
    select 1 from public.tasks t
     where t.id = p_task and public.is_active_user()
       and (t.assignee_employee_id = auth.uid()
            or (t.assignee_department_id is not null
                and t.assignee_department_id = public.my_department_id())));
$$;
revoke execute on function public.can_see_task(uuid) from public, anon;
grant execute on function public.can_see_task(uuid) to authenticated, service_role;

alter table public.tasks enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_attachments enable row level security;
revoke all on public.tasks, public.task_comments, public.task_attachments from anon, authenticated;
grant all on public.tasks, public.task_comments, public.task_attachments to service_role;
grant select on public.tasks, public.task_comments, public.task_attachments to authenticated;
-- Admin writes go straight to tasks; employees only through set_task_status / add_task_comment.
grant insert, update, delete on public.tasks to authenticated;

create policy tasks_select on public.tasks for select to authenticated using (public.can_see_task(id));
create policy tasks_admin_insert on public.tasks for insert to authenticated with check (public.is_admin());
create policy tasks_admin_update on public.tasks for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy tasks_admin_delete on public.tasks for delete to authenticated using (public.is_admin());
create policy task_comments_select on public.task_comments for select to authenticated
  using (public.can_see_task(task_id));
create policy task_attachments_select on public.task_attachments for select to authenticated
  using (public.can_see_task(task_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-attachments', 'task-attachments', false, 10485760,
  array['application/pdf', 'image/png', 'image/jpeg',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'text/plain', 'text/csv'])
on conflict (id) do nothing;

-- Status changes. Employees: in_progress / blocked / submitted on a visible task that is not completed.
-- Admins: any status; sending a submitted or completed task back to in_progress needs a comment.
create function public.set_task_status(p_task uuid, p_status public.task_status, p_comment text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_task public.tasks;
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
begin
  if auth.uid() is null or not public.can_see_task(p_task) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where id = p_task for update;
  if not public.is_admin() then
    if p_status not in ('in_progress', 'blocked', 'submitted') or v_task.status in ('completed', 'submitted') then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  elsif p_status = 'in_progress' and v_task.status in ('submitted', 'completed') and v_comment is null then
    raise exception 'a comment is required' using errcode = '22023';
  end if;
  update public.tasks set status = p_status where id = p_task;
  if v_comment is not null then
    insert into public.task_comments (task_id, author_id, body) values (p_task, auth.uid(), left(v_comment, 4000));
  end if;
end;
$$;

create function public.add_task_comment(p_task uuid, p_body text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or not public.can_see_task(p_task) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.task_comments (task_id, author_id, body)
  values (p_task, auth.uid(), trim(p_body)) returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.set_task_status(uuid, public.task_status, text) from public, anon;
revoke execute on function public.add_task_comment(uuid, text) from public, anon;
grant execute on function public.set_task_status(uuid, public.task_status, text) to authenticated;
grant execute on function public.add_task_comment(uuid, text) to authenticated;

-- Daily reminders: due tomorrow and overdue, to the assignee or every current department member.
-- Same insert as notify(); the dedupe keys make a re-run a no-op.
create function public.task_reminders()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date;
  v_n int;
begin
  select (now() at time zone reporting_tz)::date into v_today from public.org_settings;
  v_today := coalesce(v_today, current_date);
  with due as (
    select t.id, t.title, t.assignee_employee_id, t.assignee_department_id,
           case when t.due_date = v_today + 1 then 'due' else 'overdue' end as kind
      from public.tasks t
     where t.status not in ('submitted', 'completed')
       and (t.due_date = v_today + 1 or t.due_date < v_today)
  ), targets as (
    select d.id, d.title, d.kind, u.id as user_id
      from due d
      join public.employees e
        on e.id = d.assignee_employee_id or e.department_id = d.assignee_department_id
      join public.app_users u on u.id = e.id and u.status = 'active'
  ), ins as (
    insert into public.notifications (user_id, kind, title, link, dedupe_key)
    select user_id, 'task_' || kind,
           left(case kind when 'due' then 'Task due tomorrow: ' else 'Task overdue: ' end || title, 160),
           '/tasks',
           case kind when 'due' then 'task:' || id || ':due'
                     else 'task:' || id || ':overdue:' || v_today end
      from targets
    on conflict (user_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_n from ins;
  return v_n;
end;
$$;
revoke execute on function public.task_reminders() from public, anon, authenticated;
grant execute on function public.task_reminders() to service_role;

-- pg_cron is optional locally; schedule only when it can be installed.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('task-reminders', '0 22 * * *', 'select public.task_reminders()');
exception when others then
  raise notice 'pg_cron unavailable (%); task_reminders() must be scheduled elsewhere', sqlerrm;
end;
$$;

-- Every task linked to a work update must be assigned to its owner, or to the owner's current department.
create function public.check_work_update_task()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.work_updates w
      join public.tasks t on t.id = new.task_id
     where w.id = new.work_update_id
       and (t.assignee_employee_id = w.employee_id
            or t.assignee_department_id = (select e.department_id from public.employees e where e.id = w.employee_id))
  ) then
    raise exception 'task not available to this employee' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.check_work_update_task() from public, anon, authenticated;
create trigger check_work_update_task before insert or update on public.work_update_tasks
  for each row execute function public.check_work_update_task();

-- Phase 4 Task 5: employee requests with threads, attachments and admin resolution.

create type public.request_type as enum
  ('attendance_correction', 'availability_change', 'password_reset', 'document_request', 'general');
create type public.employee_request_status as enum ('open', 'awaiting_response', 'resolved', 'rejected');

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  type public.request_type not null,
  subject text not null check (length(subject) between 1 and 160),
  body text not null check (length(body) between 1 and 10000),
  work_date date,
  requested_start timestamptz,
  requested_end timestamptz,
  claimed_minutes int check (claimed_minutes is null or claimed_minutes >= 0),
  status public.employee_request_status not null default 'open',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index requests_employee on public.requests (employee_id, created_at desc);
create index requests_status on public.requests (status, updated_at desc);
create trigger set_updated_at before update on public.requests
  for each row execute function public.set_updated_at();
create trigger audit_requests after insert or update or delete on public.requests
  for each row execute function public.audit_row_change();

create table public.request_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests (id) on delete cascade,
  author_id uuid not null references public.app_users (id),
  body text not null check (length(body) between 1 and 10000),
  created_at timestamptz not null default now()
);
create index request_messages_request on public.request_messages (request_id, created_at);

create table public.request_attachments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests (id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes <= 10485760),
  created_by uuid references public.app_users (id),
  created_at timestamptz not null default now()
);
create index request_attachments_request on public.request_attachments (request_id);

alter table public.requests enable row level security;
alter table public.request_messages enable row level security;
alter table public.request_attachments enable row level security;
revoke all on public.requests, public.request_messages, public.request_attachments from anon, authenticated;
grant all on public.requests, public.request_messages, public.request_attachments to service_role;
-- Reads only: every write goes through the functions below (or the service role for attachments).
grant select on public.requests, public.request_messages, public.request_attachments to authenticated;

-- The owner (while onboarding or active) and admins.
create policy requests_select on public.requests for select to authenticated
  using (public.is_admin() or (employee_id = auth.uid() and public.is_active_user()));
create policy request_messages_select on public.request_messages for select to authenticated
  using (exists (select 1 from public.requests r where r.id = request_id));
create policy request_attachments_select on public.request_attachments for select to authenticated
  using (exists (select 1 from public.requests r where r.id = request_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('request-attachments', 'request-attachments', false, 10485760,
  array['application/pdf', 'image/png', 'image/jpeg',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'text/plain', 'text/csv'])
on conflict (id) do nothing;

-- An employee opens a request (status open) with its first message being the body itself.
create function public.create_request(
  p_type public.request_type, p_subject text, p_body text,
  p_work_date date default null, p_start timestamptz default null,
  p_end timestamptz default null, p_claimed_minutes int default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or public.is_admin() or not public.is_active_user()
     or not exists (select 1 from public.employees where id = auth.uid()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.requests (employee_id, type, subject, body, work_date, requested_start, requested_end, claimed_minutes)
  values (auth.uid(), p_type, trim(p_subject), trim(p_body), p_work_date, p_start, p_end, p_claimed_minutes)
  returning id into v_id;
  return v_id;
end;
$$;

-- A reply from the owner (back to open) or an admin (awaiting_response). Closed threads stay closed.
create function public.add_request_message(p_request uuid, p_body text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_req public.requests;
  v_id uuid;
begin
  select * into v_req from public.requests where id = p_request for update;
  if auth.uid() is null or v_req.id is null
     or not (public.is_admin() or (v_req.employee_id = auth.uid() and public.is_active_user())) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_req.status in ('resolved', 'rejected') then
    raise exception 'request is closed' using errcode = '22023';
  end if;
  insert into public.request_messages (request_id, author_id, body)
  values (p_request, auth.uid(), trim(p_body)) returning id into v_id;
  update public.requests
     set status = case when public.is_admin() then 'awaiting_response' else 'open' end::public.employee_request_status
   where id = p_request;
  return v_id;
end;
$$;

-- Admin only: resolved or rejected, with a required final message.
create function public.resolve_request(p_request uuid, p_status public.employee_request_status, p_body text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status not in ('resolved', 'rejected') or length(trim(coalesce(p_body, ''))) = 0 then
    raise exception 'a final message is required' using errcode = '22023';
  end if;
  update public.requests set status = p_status
   where id = p_request and status in ('open', 'awaiting_response');
  if not found then
    raise exception 'request not open' using errcode = '22023';
  end if;
  insert into public.request_messages (request_id, author_id, body) values (p_request, auth.uid(), trim(p_body));
end;
$$;

revoke execute on function public.create_request(public.request_type, text, text, date, timestamptz, timestamptz, int) from public, anon;
revoke execute on function public.add_request_message(uuid, text) from public, anon;
revoke execute on function public.resolve_request(uuid, public.employee_request_status, text) from public, anon;
grant execute on function public.create_request(public.request_type, text, text, date, timestamptz, timestamptz, int) to authenticated;
grant execute on function public.add_request_message(uuid, text) to authenticated;
grant execute on function public.resolve_request(uuid, public.employee_request_status, text) to authenticated;

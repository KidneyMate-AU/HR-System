-- Phase 5 Task 9: restricted Drive archiving. Jobs can now point at a stored document version.
-- Identity, tax and banking records (folder 02) are never queued; 04 stays the work-update flow.

alter table public.drive_sync_jobs alter column work_update_id drop not null;
alter table public.drive_sync_jobs
  add column document_version_id uuid unique references public.employee_document_versions (id) on delete cascade,
  add column destination text check (destination in
    ('agreements', 'invoices', 'service_hours', 'payment_confirmations', 'transfer_evidence', 'security_access')),
  -- Non-financial naming inputs: document reference, period (YYYY-MM), agreement type label.
  add column meta jsonb not null default '{}'::jsonb,
  add constraint drive_sync_jobs_exactly_one check (
    (work_update_id is not null and document_version_id is null and destination is null)
    or (work_update_id is null and document_version_id is not null and destination is not null));

-- Belt and braces: whatever the destination says, an identity document is never queued.
create function public.drive_sync_jobs_no_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.document_version_id is not null and exists (
    select 1 from public.employee_document_versions v
      join public.employee_documents d on d.id = v.document_id
     where v.id = new.document_version_id and d.type = 'identification') then
    raise exception 'identity records are never archived to Drive' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger drive_sync_jobs_no_identity before insert or update on public.drive_sync_jobs
  for each row execute function public.drive_sync_jobs_no_identity();

drop function public.claim_drive_sync_job(uuid);
create function public.claim_drive_sync_job(p_work_update uuid default null, p_document_version uuid default null)
returns table (attempts int, next_attempt_at timestamptz)
language sql set search_path = ''
as $$
  update public.drive_sync_jobs j set claimed_until = now() + interval '5 minutes'
   where ((p_work_update is not null and j.work_update_id = p_work_update)
       or (p_document_version is not null and j.document_version_id = p_document_version))
     and j.status = 'queued' and j.next_attempt_at <= now()
     and (j.claimed_until is null or j.claimed_until < now())
  returning j.attempts, j.next_attempt_at;
$$;
revoke execute on function public.claim_drive_sync_job(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_drive_sync_job(uuid, uuid) to service_role;

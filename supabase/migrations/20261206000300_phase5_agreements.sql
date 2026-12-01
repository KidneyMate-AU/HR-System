-- Phase 5 Task 4: agreements, built on the offer-letter pipeline.

create type public.agreement_type as enum (
  'offer_letter', 'independent_contractor_agreement', 'statement_of_work', 'ip_assignment', 'nda',
  'information_security_agreement', 'contractor_information_declaration', 'agreement_variation',
  'termination_notice', 'comprehensive_service_agreement');

alter type public.document_type add value if not exists 'signed_agreement';
alter type public.document_type add value if not exists 'invoice';
alter type public.document_type add value if not exists 'service_statement';
alter type public.document_type add value if not exists 'payment_confirmation';
alter type public.document_type add value if not exists 'transfer_receipt';
alter type public.document_type add value if not exists 'compliance_evidence';
alter type public.document_type add value if not exists 'reimbursement_receipt';

alter table public.offer_letter_templates
  add column agreement_type public.agreement_type not null default 'offer_letter';
drop index public.offer_letter_templates_one_default;
create unique index offer_letter_templates_one_default on public.offer_letter_templates (agreement_type) where is_default;

alter table public.offer_letters
  add column agreement_type public.agreement_type not null default 'offer_letter',
  add column title text check (title is null or length(title) between 1 and 120),
  add column parent_id uuid references public.offer_letters (id),
  add column signed_document_version_id uuid references public.employee_document_versions (id);
create index offer_letters_parent_idx on public.offer_letters (parent_id) where parent_id is not null;

alter table public.offer_letter_versions
  add column checksum text,
  add column entity_snapshot jsonb;
-- Old rows keep no checksum; every new row must carry one.
alter table public.offer_letter_versions
  add constraint offer_letter_versions_checksum_set check (checksum is not null) not valid;

-- Issued versions are the record of what was agreed: once the agreement is answered they can't change.
create function public.guard_offer_version_frozen()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if exists (select 1 from public.offer_letters o
              where o.id = old.offer_id and o.status in ('accepted', 'declined')) then
    raise exception 'This offer has already been answered.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_offer_version_frozen() from public, anon, authenticated, service_role;
create trigger guard_offer_version_frozen before update on public.offer_letter_versions
  for each row execute function public.guard_offer_version_frozen();

-- Answered agreements stay frozen, except that a signed copy can still be attached.
create or replace function public.guard_offer_response()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status in ('accepted', 'declined')
     and not (coalesce(current_setting('app.offer_signed_copy', true), '') = new.id::text
              and (to_jsonb(new) - 'signed_document_version_id' - 'updated_at')
                  is not distinct from (to_jsonb(old) - 'signed_document_version_id' - 'updated_at')) then
    raise exception 'This offer has already been answered.' using errcode = 'P0001';
  end if;

  if (new.status in ('accepted', 'declined') and (tg_op = 'INSERT' or new.status is distinct from old.status)
      or (tg_op = 'INSERT' and (new.responded_version_id is not null or new.responded_at is not null))
      or (tg_op = 'UPDATE' and (new.responded_version_id is distinct from old.responded_version_id
                                or new.responded_at is distinct from old.responded_at)))
     and coalesce(current_setting('app.offer_response', true), '') is distinct from new.id::text then
    raise exception 'offer responses can only be recorded by the employee' using errcode = '42501';
  end if;

  return new;
end;
$$;

-- The owner or an admin attaches an uploaded signed copy (a signed_agreement document version).
create function public.attach_signed_copy(p_offer_id uuid, p_version_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_offer public.offer_letters%rowtype;
  v_doc uuid;
begin
  if auth.uid() is null or not (public.is_admin() or public.is_active_user()) then
    raise exception 'account is not active' using errcode = '42501';
  end if;
  select * into v_offer from public.offer_letters where id = p_offer_id for update;
  if not found or not (public.is_admin() or v_offer.employee_id = auth.uid()) then
    raise exception 'agreement not found' using errcode = '42501';
  end if;
  if v_offer.status not in ('issued', 'accepted') then
    raise exception 'A signed copy can be added once the agreement is issued.' using errcode = 'P0001';
  end if;
  select d.id into v_doc
    from public.employee_document_versions v
    join public.employee_documents d on d.id = v.document_id
   where v.id = p_version_id and d.employee_id = v_offer.employee_id and d.type = 'signed_agreement';
  if v_doc is null then
    raise exception 'That file is not a signed copy for this agreement.' using errcode = '22023';
  end if;
  perform set_config('app.offer_signed_copy', p_offer_id::text, true);
  update public.offer_letters set signed_document_version_id = p_version_id where id = p_offer_id;
  perform set_config('app.offer_signed_copy', '', true);
  update public.employee_documents set visible_to_employee = true where id = v_doc;
end;
$$;
revoke execute on function public.attach_signed_copy(uuid, uuid) from public, anon, service_role;
grant execute on function public.attach_signed_copy(uuid, uuid) to authenticated;

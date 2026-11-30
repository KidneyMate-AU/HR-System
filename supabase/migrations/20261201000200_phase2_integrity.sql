-- Phase 2 integrity fixes (Task 1 review, fix round 1):
--   1. Offer draft text moves to the admin-only offer_letter_drafts table.
--   2. Offer responses can be recorded only by respond_to_offer; answered offers are frozen.
--   3. No admin DELETE on offer_letters or offer_letter_templates.
--   4. Version pointers must reference a version of their own parent (composite FKs).
--   5. Bucket settings are re-asserted.
--   6. save_onboarding_draft enforces the profile whitelist; the draft is kept out of the audit log.
--   7. Length checks on templates.

-- ---------------------------------------------------------------------------
-- Audit: optional id-column argument; employees' onboarding_draft never logged
-- ---------------------------------------------------------------------------
-- TG_ARGV[0] names the column used as entity_id (default 'id', then 'key'). For employees,
-- onboarding_draft is stripped from the logged row, and an update that changes nothing
-- else (the onboarding autosave) writes no audit row.
create or replace function public.audit_row_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_id_col text := coalesce(tg_argv[0], 'id');
  v_strip text[] := case when tg_table_name = 'employees' then array['onboarding_draft'] else array[]::text[] end;
  v_old jsonb;
  v_new jsonb;
  v_changes jsonb;
  v_id text;
begin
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
  values (auth.uid(), tg_op, tg_table_name, v_id, v_changes);
  return null;
end;
$$;
revoke execute on function public.audit_row_change() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. offer_letter_drafts (admin only); drop offer_letters.draft_body_md
-- ---------------------------------------------------------------------------
create table public.offer_letter_drafts (
  offer_id uuid primary key references public.offer_letters (id),
  body_md text not null check (length(body_md) <= 20000),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

insert into public.offer_letter_drafts (offer_id, body_md)
select o.id, o.draft_body_md from public.offer_letters o;

alter table public.offer_letters drop column draft_body_md;

create trigger set_updated_at before update on public.offer_letter_drafts
  for each row execute function public.set_updated_at();
create trigger audit_row_change after insert or update or delete on public.offer_letter_drafts
  for each row execute function public.audit_row_change('offer_id');

revoke all on public.offer_letter_drafts from anon, authenticated;
grant select, insert, update on public.offer_letter_drafts to authenticated;

alter table public.offer_letter_drafts enable row level security;
create policy offer_letter_drafts_select on public.offer_letter_drafts for select to authenticated
  using (public.is_admin());
create policy offer_letter_drafts_insert on public.offer_letter_drafts for insert to authenticated
  with check (public.is_admin());
create policy offer_letter_drafts_update on public.offer_letter_drafts for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- 2. Offer responses: only respond_to_offer records them; answered offers are frozen
-- ---------------------------------------------------------------------------
alter table public.offer_letters
  add constraint offer_letters_response_consistent check (
    (status in ('accepted', 'declined')) = (responded_version_id is not null and responded_at is not null)),
  add constraint offer_letters_issued_has_version check (status = 'draft' or current_version_id is not null);

-- Applies to every role, the service role and postgres included. The only way past the
-- response check is the transaction-local marker respond_to_offer sets for one offer id;
-- API roles cannot set it (set_config is not exposed through PostgREST).
create function public.guard_offer_response()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status in ('accepted', 'declined') then
    raise exception 'This offer has already been answered.' using errcode = 'P0001';
  end if;

  if (new.status in ('accepted', 'declined')
      or (tg_op = 'INSERT' and (new.responded_version_id is not null or new.responded_at is not null))
      or (tg_op = 'UPDATE' and (new.responded_version_id is distinct from old.responded_version_id
                                or new.responded_at is distinct from old.responded_at)))
     and coalesce(current_setting('app.offer_response', true), '') is distinct from new.id::text then
    raise exception 'offer responses can only be recorded by the employee' using errcode = '42501';
  end if;

  return new;
end;
$$;
revoke execute on function public.guard_offer_response() from public, anon, authenticated, service_role;

create trigger guard_offer_response before insert or update on public.offer_letters
  for each row execute function public.guard_offer_response();

create or replace function public.respond_to_offer(p_offer_id uuid, p_version_id uuid, p_accept boolean)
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

  perform set_config('app.offer_response', p_offer_id::text, true);
  update public.offer_letters
     set status = case when p_accept then 'accepted'::public.offer_status else 'declined'::public.offer_status end,
         responded_version_id = p_version_id,
         responded_at = now()
   where id = p_offer_id;
  perform set_config('app.offer_response', '', true);
end;
$$;
revoke execute on function public.respond_to_offer(uuid, uuid, boolean) from public, anon, service_role;
grant execute on function public.respond_to_offer(uuid, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. No admin DELETE on offers or offer templates
-- ---------------------------------------------------------------------------
drop policy offer_letters_delete on public.offer_letters;
drop policy offer_letter_templates_delete on public.offer_letter_templates;
revoke delete on public.offer_letters, public.offer_letter_templates from authenticated;

-- ---------------------------------------------------------------------------
-- 4. Composite FKs: a version pointer must reference a version of the same parent
-- ---------------------------------------------------------------------------
alter table public.employee_document_versions
  add constraint employee_document_versions_document_id_id_key unique (document_id, id);
alter table public.employee_documents
  drop constraint employee_documents_current_version_id_fkey,
  add constraint employee_documents_current_version_fkey
    foreign key (id, current_version_id) references public.employee_document_versions (document_id, id)
    deferrable initially deferred;

alter table public.offer_letter_versions
  add constraint offer_letter_versions_offer_id_id_key unique (offer_id, id);
alter table public.offer_letters
  drop constraint offer_letters_current_version_id_fkey,
  drop constraint offer_letters_responded_version_id_fkey,
  add constraint offer_letters_current_version_fkey
    foreign key (id, current_version_id) references public.offer_letter_versions (offer_id, id)
    deferrable initially deferred,
  add constraint offer_letters_responded_version_fkey
    foreign key (id, responded_version_id) references public.offer_letter_versions (offer_id, id)
    deferrable initially deferred;

-- ---------------------------------------------------------------------------
-- 5. Re-assert bucket settings (a pre-existing bucket keeps nothing of its own)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('hr-documents', 'hr-documents', false, 10485760,
   array['application/pdf', 'image/png', 'image/jpeg',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
  ('avatars', 'avatars', false, 2097152, array['image/png', 'image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- 6. One profile whitelist, enforced when the onboarding draft is saved too
-- ---------------------------------------------------------------------------
create function private.editable_profile_fields()
returns text[]
language sql immutable set search_path = ''
as $$
  select array[
    'preferred_name', 'phone', 'date_of_birth', 'address_line1', 'address_line2', 'city',
    'state_region', 'postcode', 'country', 'linkedin_url', 'portfolio_url']::text[];
$$;
revoke execute on function private.editable_profile_fields() from public, anon, authenticated, service_role;

create or replace function private.apply_profile_patch(p_user uuid, p jsonb)
returns void
language plpgsql set search_path = ''
as $$
declare
  v_allowed constant text[] := private.editable_profile_fields();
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

-- Keys are checked against the whitelist and values must be strings or null. Value
-- formats (URL, country, date) are checked at submit, so half-typed input still autosaves.
create or replace function public.save_onboarding_draft(p jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_status public.account_status;
  v_submitted timestamptz;
  v_key text;
  v_val jsonb;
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
  for v_key, v_val in select e.key, e.value from jsonb_each(p) e loop
    if not (v_key = any (private.editable_profile_fields())) then
      raise exception 'field not editable' using errcode = '22023', detail = v_key;
    end if;
    if jsonb_typeof(v_val) not in ('string', 'null') then
      raise exception 'invalid value' using errcode = '22023', detail = v_key;
    end if;
  end loop;

  update public.employees set onboarding_draft = p where id = auth.uid();
end;
$$;
revoke execute on function public.save_onboarding_draft(jsonb) from public, anon, service_role;
grant execute on function public.save_onboarding_draft(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Template length checks
-- ---------------------------------------------------------------------------
alter table public.email_templates
  add constraint email_templates_subject_length check (length(subject) between 1 and 200),
  add constraint email_templates_body_md_length check (length(body_md) <= 10000);
alter table public.offer_letter_templates
  add constraint offer_letter_templates_name_length check (length(name) between 1 and 120),
  add constraint offer_letter_templates_body_md_length check (length(body_md) <= 20000);

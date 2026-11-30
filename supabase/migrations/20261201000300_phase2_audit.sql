-- Phase 2 final review fixes.
--   1. The audit actor falls back to the row's own author column when there is no signed-in
--      user (service-role writes), so those rows aren't anonymous.
--   2. Issuing an activation or password-reset token is audited (never the hash).
--   3. An archived account can never leave `archived`.
--   4. An employee only sees document versions up to the document's current one, so a PDF
--      uploaded ahead of an offer being issued stays hidden.

-- ---------------------------------------------------------------------------
-- 1. Audit actor
-- ---------------------------------------------------------------------------
-- Same as before, except actor_id is coalesce(auth.uid(), the row's author). The author is
-- `updated_by` on any change, and created_by / uploaded_by / issued_by on an insert only
-- (on later changes they name who made the row, not who is changing it).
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
  v_row jsonb;
  v_actor uuid;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_actor := coalesce(
    auth.uid(),
    nullif(case when tg_op = 'INSERT'
                then coalesce(v_row ->> 'updated_by', v_row ->> 'created_by', v_row ->> 'uploaded_by', v_row ->> 'issued_by')
                else v_row ->> 'updated_by' end, '')::uuid);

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
  values (v_actor, tg_op, tg_table_name, v_id, v_changes);
  return null;
end;
$$;
revoke execute on function public.audit_row_change() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Token issue is audited
-- ---------------------------------------------------------------------------
create function public.audit_token_issued()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.audit_log (actor_id, action, entity_type, entity_id, changes)
  values (coalesce(auth.uid(), new.created_by), 'token_issued', 'auth_tokens', new.user_id::text,
          jsonb_build_object('kind', new.kind));
  return null;
end;
$$;
revoke execute on function public.audit_token_issued() from public, anon, authenticated, service_role;

create trigger audit_token_issued after insert on public.auth_tokens
  for each row execute function public.audit_token_issued();

-- ---------------------------------------------------------------------------
-- 3. Archived is final
-- ---------------------------------------------------------------------------
create function public.guard_archived_account()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.status = 'archived' and new.status is distinct from 'archived' then
    raise exception 'Archived accounts can''t be restored.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_archived_account() from public, anon, authenticated, service_role;

create trigger guard_archived_account before update on public.app_users
  for each row execute function public.guard_archived_account();

-- ---------------------------------------------------------------------------
-- 4. Employees see only versions up to the current one
-- ---------------------------------------------------------------------------
-- A function, because a policy that selects from its own table recurses.
create function public.document_current_version_no(p_document uuid)
returns int
language sql stable security definer set search_path = ''
as $$
  select v.version_no
    from public.employee_documents d
    join public.employee_document_versions v on v.id = d.current_version_id
   where d.id = p_document;
$$;
revoke execute on function public.document_current_version_no(uuid) from public, anon;
grant execute on function public.document_current_version_no(uuid) to authenticated;

drop policy employee_document_versions_select on public.employee_document_versions;
create policy employee_document_versions_select on public.employee_document_versions for select to authenticated
  using (public.is_admin()
    or (version_no <= public.document_current_version_no(document_id)
      and exists (
        select 1 from public.employee_documents d
         where d.id = document_id and d.employee_id = auth.uid()
           and d.visible_to_employee and public.is_active_user())));

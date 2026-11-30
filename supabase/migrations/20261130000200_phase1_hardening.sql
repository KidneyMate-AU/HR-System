-- Phase 1 hardening: default privileges for objects created by later migrations, and
-- set_display_tz restricted to active users.

-- ---------------------------------------------------------------------------
-- Default privileges
-- ---------------------------------------------------------------------------
-- Default privileges belong to the role that creates the object. Migrations run as
-- `postgres` (it owns every table and function in public), and Supabase ships a
-- per-schema default that grants EXECUTE, and ALL on tables and sequences, to anon and
-- authenticated for whatever `postgres` creates in public.
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on tables from anon;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon;

-- PUBLIC's EXECUTE on new functions is a global (not per-schema) default, and a
-- per-schema revoke cannot take away a global grant, so the line above alone leaves
-- every new function callable by anon through PUBLIC. Revoke it globally for postgres;
-- each migration then grants EXECUTE explicitly, as the foundation migration does.
alter default privileges for role postgres
  revoke execute on functions from public;

-- The audit_log identity sequence picked up the old defaults. Inserts into audit_log
-- happen only in the security-definer trigger (as postgres), so no API role needs it.
revoke all on sequence public.audit_log_id_seq from anon, authenticated;

-- ---------------------------------------------------------------------------
-- set_display_tz: only an onboarding or active user may change their zone
-- ---------------------------------------------------------------------------
create or replace function public.set_display_tz(p_tz text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_active_user() then
    raise exception 'set_display_tz: account is not active' using errcode = '42501';
  end if;
  update public.app_users set display_tz = p_tz where id = auth.uid();
end;
$$;

-- create or replace keeps the existing ACL; restate it so this file stands on its own.
revoke execute on function public.set_display_tz(text) from public, anon;
grant execute on function public.set_display_tz(text) to authenticated, service_role;

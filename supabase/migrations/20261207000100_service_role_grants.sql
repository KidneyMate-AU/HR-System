-- Newer hosted Supabase projects no longer grant public-schema privileges to service_role
-- by default; the local stack still does, which is what every test ran against.
-- Restore the same grants explicitly so hosted behaves like local. service_role is the
-- server-only key and already bypasses RLS.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges for role postgres in schema public grant all on tables to service_role;
alter default privileges for role postgres in schema public grant all on sequences to service_role;
alter default privileges for role postgres in schema public grant execute on functions to service_role;

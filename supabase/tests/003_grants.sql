begin;
select plan(18);

-- ---------------------------------------------------------------------------
-- anon: no table, sequence or function privileges in public
-- ---------------------------------------------------------------------------
select is(
  array(
    select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace
       and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
         or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete')
         or has_table_privilege('anon', c.oid, 'truncate') or has_table_privilege('anon', c.oid, 'references')
         or has_table_privilege('anon', c.oid, 'trigger'))
     order by 1),
  '{}'::text[],
  'anon has no privilege on any public table or view');

select is(
  array(
    select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
       and (has_sequence_privilege('anon', c.oid, 'usage') or has_sequence_privilege('anon', c.oid, 'select')
         or has_sequence_privilege('anon', c.oid, 'update'))
     order by 1),
  '{}'::text[],
  'anon has no privilege on any public sequence');

-- Supabase itself needs no public function for anon (its own live in auth, storage, graphql...).
select is(
  array(
    select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and has_function_privilege('anon', p.oid, 'execute')
     order by 1),
  '{}'::text[],
  'anon cannot execute any public function');

select ok(not has_function_privilege('anon', 'public.is_admin()', 'execute'), 'anon cannot execute is_admin');
select ok(not has_function_privilege('anon', 'public.is_active_user()', 'execute'), 'anon cannot execute is_active_user');
select ok(not has_function_privilege('anon', 'public.auth_email_for_username(text)', 'execute'),
  'anon cannot execute auth_email_for_username');
select ok(not has_function_privilege('anon', 'public.rate_limit_hit(text, integer, integer)', 'execute'),
  'anon cannot execute rate_limit_hit');
select ok(not has_function_privilege('anon', 'public.set_display_tz(text)', 'execute'), 'anon cannot execute set_display_tz');

-- ---------------------------------------------------------------------------
-- Default privileges: objects a later migration creates (as postgres) start closed
-- ---------------------------------------------------------------------------
create function public.zz_grants_probe() returns int language sql as 'select 1';
create table public.zz_grants_probe_t (id int generated always as identity primary key);

select ok(not has_function_privilege('anon', 'public.zz_grants_probe()', 'execute'),
  'a new public function is not executable by anon');
select ok(not has_function_privilege('authenticated', 'public.zz_grants_probe()', 'execute'),
  'a new public function is not executable by authenticated');
select ok(not has_table_privilege('anon', 'public.zz_grants_probe_t', 'select'),
  'a new public table grants anon nothing');
select ok(not has_sequence_privilege('anon', 'public.zz_grants_probe_t_id_seq', 'usage'),
  'a new public sequence grants anon nothing');

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
select tests.create_user('grants-emp@t.test', 'employee', 'active', 'GrantsEmployee') as emp \gset
select tests.create_user('grants-sus@t.test', 'employee', 'suspended', 'GrantsSuspended') as sus \gset

-- ---------------------------------------------------------------------------
-- An employee cannot promote themselves
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'emp'::uuid);
with u as (update public.app_users set role = 'admin' where id = :'emp'::uuid returning 1)
select is((select count(*) from u), 0::bigint, 'employee self-promotion updates 0 rows');

-- ---------------------------------------------------------------------------
-- audit_log is not writable through the API roles
-- ---------------------------------------------------------------------------
select throws_ok(
  $$insert into public.audit_log (action, entity_type) values ('INSERT', 'forged')$$,
  '42501', null, 'authenticated cannot insert into audit_log');

-- An active user may still change their own display zone.
select lives_ok($$select public.set_display_tz('Australia/Melbourne')$$, 'active user can set_display_tz');

-- ---------------------------------------------------------------------------
-- A suspended user cannot change their display zone
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'sus'::uuid);
select throws_ok($$select public.set_display_tz('Australia/Melbourne')$$, '42501', null,
  'suspended user cannot call set_display_tz');
select tests.clear_authentication();

select is((select role::text from public.app_users where id = :'emp'::uuid), 'employee',
  'the employee''s role is unchanged');
select is((select display_tz from public.app_users where id = :'sus'::uuid), 'Asia/Dhaka',
  'the suspended user''s display zone is unchanged');

select * from finish();
rollback;

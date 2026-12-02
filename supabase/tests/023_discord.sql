begin;
select plan(4);

select tests.create_user('dc-a@t.test', 'employee', 'active', 'DcA') as a \gset
select tests.create_user('dc-b@t.test', 'employee', 'active', 'DcB') as b \gset
update public.app_users set discord_user_id = 'disc-1', discord_linked_at = now() where id = :'a'::uuid;

select throws_ok($$update public.app_users set discord_user_id = 'disc-1' where id = $$ || quote_literal(:'b'),
  '23505', null, 'a Discord id can be linked to one account only');

select tests.authenticate_as(:'b'::uuid);
with u as (update public.app_users set discord_user_id = 'disc-2', discord_linked_at = now() where id = :'b'::uuid returning 1)
select is((select count(*) from u), 0::bigint, 'an employee cannot set their own Discord link');
with u as (update public.app_users set discord_user_id = null where id = :'a'::uuid returning 1)
select is((select count(*) from u), 0::bigint, 'an employee cannot clear someone else''s Discord link');
select tests.clear_authentication();

select is((select discord_user_id from public.app_users where id = :'b'::uuid), null, 'employee B is still unlinked');

select * from finish();
rollback;

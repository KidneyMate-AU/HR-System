begin;
select plan(13);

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
select throws_ok($$select * from public.discord_channels$$, '42501', null, 'authenticated cannot select discord_channels');
select tests.clear_authentication();
select is((select discord_user_id from public.app_users where id = :'b'::uuid), null, 'employee B is still unlinked');

-- Routing: configured purpose -> exactly one outbox row, deduped; others none.
insert into public.discord_channels (purpose, ciphertext) values ('tasks', 'sealed-secret-value');
select public.notify(:'a'::uuid, 'task_assigned', 'Secret title', '/tasks', 'dc-1');
select public.notify(:'a'::uuid, 'task_assigned', 'Secret title', '/tasks', 'dc-1');
select is((select count(*) from public.outbound_messages where channel = 'discord' and to_user = :'a'::uuid), 1::bigint,
  'a task notification makes one discord outbox row, and a repeat makes none');
select is((select payload from public.outbound_messages where channel = 'discord' and to_user = :'a'::uuid),
  '{"kind": "task_assigned", "link": "/tasks"}'::jsonb, 'the outbox row carries only the kind and the path');
select public.notify(:'a'::uuid, 'invoice_submitted', 'x', '/payments', 'dc-2');
select public.notify(:'a'::uuid, 'availability_request', 'x', '/availability', 'dc-3');
select is((select count(*) from public.outbound_messages where channel = 'discord' and to_user = :'a'::uuid), 1::bigint,
  'an unmapped kind and an unconfigured purpose add nothing');

select is((select count(*) from public.audit_log where entity_type = 'discord_channels' and changes::text like '%sealed-secret-value%'), 0::bigint,
  'the audit trail never holds the ciphertext');
select is((select count(*) from public.audit_log where entity_type = 'discord_channels' and entity_id = 'tasks' and created_at = now()), 1::bigint,
  'the channel change is audited under its purpose');

-- Work-update reminders
insert into public.departments (name) values ('Development') on conflict do nothing;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select u, 'DC-' || left(u::text, 6), 'Dev', dp.id, '2025-01-01'
  from (values (:'a'::uuid), (:'b'::uuid)) v(u), public.departments dp where lower(dp.name) = 'development';
insert into public.shifts (employee_id, work_date, clock_on_at, original_clock_on_at)
select :'a'::uuid, (now() at time zone coalesce(reporting_tz, 'UTC'))::date, now() - interval '3 hours', now() - interval '3 hours' from public.org_settings;
select is(public.work_update_reminders(), 1, 'one reminder: only the person with a shift and no update');
select is(public.work_update_reminders(), 0, 'and only once');
select is((select count(*) from public.notifications where kind = 'work_update_reminder' and user_id = :'b'::uuid), 0::bigint,
  'someone without a shift gets none');

select * from finish();
rollback;

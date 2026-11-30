begin;
select plan(8);

select tests.create_user('p4na@t.test', 'employee', 'active', 'NotifAlpha') as a \gset
select tests.create_user('p4nb@t.test', 'employee', 'active', 'NotifBeta') as b \gset
select tests.create_user('p4nadm@t.test', 'admin', 'active', 'NotifBoss') as adm \gset

set local role service_role;
select public.notify(:'a', 'test', 'Hello', '/staff', 'k1');
select public.notify(:'a', 'test', 'Hello again', '/staff', 'k1');
select public.notify(:'b', 'test', 'For B', null, 'k1');
reset role;

select is((select count(*)::int from public.notifications where user_id = :'a'), 1, 'same dedupe key twice yields one row');

select tests.authenticate_as(:'a');
select is((select count(*)::int from public.notifications), 1, 'a user sees only their own notifications');
select is((select count(*)::int from public.notifications where user_id = :'b'), 0, 'a user cannot read another user''s notifications');
select throws_ok($$update public.notifications set title = 'x'$$, '42501', null, 'a user cannot change title');
select lives_ok($$update public.notifications set read_at = now()$$, 'a user can set read_at');
select throws_ok(format($$select public.notify(%L, 'test', 'x', null, 'k9')$$, :'b'), '42501', null, 'a user cannot notify another employee');
select lives_ok(format($$select public.notify(%L, 'test', 'x', null, 'k9')$$, :'adm'), 'a user can notify an admin');
select tests.clear_authentication();

select throws_ok($$set local role authenticated; select * from public.outbound_messages$$, '42501', null, 'outbox is service-role only');

select * from finish();
rollback;

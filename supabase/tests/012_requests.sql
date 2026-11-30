begin;
select plan(12);

select tests.create_user('p4ra@t.test', 'employee', 'active', 'RqAlpha') as a \gset
select tests.create_user('p4rb@t.test', 'employee', 'active', 'RqBeta') as b \gset
select tests.create_user('p4radm@t.test', 'admin', 'active', 'RqBoss') as adm \gset
insert into public.departments (name) values ('RqDept');
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select v.id, v.code, 'Dev', d.id, '2026-01-01'
  from (values (:'a'::uuid, 'RQ101'), (:'b'::uuid, 'RQ102')) v (id, code)
 cross join (select id from public.departments where name = 'RqDept') d;
reset role;

select tests.authenticate_as(:'a');
select public.create_request('password_reset', 'Locked out', 'Please reset') as rid \gset
select is((select count(*)::int from public.requests), 1, 'employee opens a request');
select is((select status::text from public.requests), 'open', 'new request is open');
select throws_ok($$select public.resolve_request((select id from public.requests), 'resolved', 'done')$$,
  '42501', null, 'employee cannot resolve');
select throws_ok($$update public.requests set status = 'resolved'$$, '42501', null, 'employee cannot update status directly');
select tests.clear_authentication();

select tests.authenticate_as(:'b');
select is((select count(*)::int from public.requests), 0, 'B cannot read A''s request');
select is((select count(*)::int from public.request_messages), 0, 'B cannot read A''s thread');
select throws_ok(format('select public.add_request_message(%L, ''x'')', :'rid'),
  '42501', null, 'B cannot reply to a request they cannot see');
select tests.clear_authentication();

select tests.authenticate_as(:'adm', 'aal2');
select lives_ok($$select public.add_request_message((select id from public.requests), 'Checking')$$, 'admin replies');
select is((select status::text from public.requests), 'awaiting_response', 'admin reply -> awaiting_response');
select tests.clear_authentication();

select tests.authenticate_as(:'a');
select lives_ok($$select public.add_request_message((select id from public.requests), 'Thanks')$$, 'employee replies');
select is((select status::text from public.requests), 'open', 'employee reply -> open');
select tests.clear_authentication();

select tests.authenticate_as(:'adm', 'aal2');
select public.resolve_request((select id from public.requests), 'resolved', 'Done');
select tests.clear_authentication();
select is((select status::text || ':' || (select count(*) from public.request_messages) from public.requests), 'resolved:3', 'resolution adds the final message');

select * from finish();
rollback;

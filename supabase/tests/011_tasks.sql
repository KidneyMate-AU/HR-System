begin;
select plan(12);

select tests.create_user('p4ta@t.test', 'employee', 'active', 'TkAlpha') as a \gset
select tests.create_user('p4tb@t.test', 'employee', 'active', 'TkBeta') as b \gset
select tests.create_user('p4tadm@t.test', 'admin', 'active', 'TkBoss') as adm \gset
insert into public.departments (name) values ('TkDev'), ('TkOps');
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select v.id, v.code, 'Dev', d.id, '2026-01-01'
  from (values (:'a'::uuid, 'TK101'), (:'b'::uuid, 'TK102')) v (id, code)
 cross join (select id from public.departments where name = 'TkDev') d;
insert into public.tasks (title, assignee_department_id, created_by)
select 'Dept task', id, :'adm' from public.departments where name = 'TkDev';
insert into public.tasks (title, assignee_employee_id, created_by, due_date)
values ('A only', :'a', :'adm', (now() at time zone (select reporting_tz from public.org_settings))::date + 1);
reset role;

select tests.authenticate_as(:'a');
select is((select count(*)::int from public.tasks), 2, 'A sees the department task and their own');
select lives_ok($$select public.set_task_status((select id from public.tasks where title = 'A only'), 'submitted', null)$$,
  'employee can submit');
select throws_ok($$select public.set_task_status((select id from public.tasks where title = 'Dept task'), 'completed', null)$$,
  '42501', null, 'employee cannot set completed');
update public.tasks set status = 'completed';
select tests.clear_authentication();
select is((select count(*)::int from public.tasks where status = 'completed'), 0, 'employee cannot update tasks directly');

select tests.authenticate_as(:'b');
select is((select count(*)::int from public.tasks where title = 'A only'), 0, 'B cannot read A''s task');
select is((select count(*)::int from public.tasks where title = 'Dept task'), 1, 'B sees the department task');
select throws_ok($$select public.add_task_comment((select id from public.tasks where title = 'A only'), 'hi')$$,
  '42501', null, 'B cannot comment on A''s task');
select tests.clear_authentication();

-- A moves department: the department task disappears.
update public.employees set department_id = (select id from public.departments where name = 'TkOps') where id = :'a';
select tests.authenticate_as(:'a');
select is((select count(*)::int from public.tasks where title = 'Dept task'), 0, 'department task invisible after moving');
select tests.clear_authentication();

select tests.authenticate_as(:'adm', 'aal2');
select throws_ok($$select public.set_task_status((select id from public.tasks where title = 'A only'), 'in_progress', null)$$,
  '22023', null, 'admin sending back needs a comment');
select tests.clear_authentication();

select tests.authenticate_as(:'b');
select throws_ok($$select public.save_work_update(current_date, 'x', '[]', array[(select id from public.tasks where title = 'A only')], false)$$,
  '42501', null, 'cannot link a task not visible to the owner');
select lives_ok($$select public.save_work_update(current_date, 'x', '[]', array[(select id from public.tasks where title = 'Dept task')], false)$$,
  'can link a department task');
select tests.clear_authentication();

select public.task_reminders();
select public.task_reminders();
select is((select count(*)::int from public.notifications where kind = 'task_due'), 0,
  'submitted tasks get no reminder, and re-runs add nothing');
select * from finish();
rollback;

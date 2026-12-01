begin;
select plan(18);

select tests.create_user('p5ra@t.test', 'employee', 'active', 'P5RA') as a \gset
select tests.create_user('p5rb@t.test', 'employee', 'active', 'P5RB') as b \gset
select tests.create_user('p5radm@t.test', 'admin', 'active', 'P5RAdmin') as adm \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date, engagement_type)
select u, c, 'Dev', d.id, '2026-01-01', 'contractor'
  from public.departments d, (values (:'a'::uuid, 'TST7001'), (:'b'::uuid, 'TST7002')) v(u, c)
 where lower(d.name) = 'development';
insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by)
values ('00000000-0000-4000-d000-00000000d0a1', :'a', 'compliance_evidence', 'Evidence', true, :'a'),
       ('00000000-0000-4000-d000-00000000d0b1', :'b', 'compliance_evidence', 'Evidence', true, :'b');
insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
values ('00000000-0000-4000-d000-0000000000a1', '00000000-0000-4000-d000-00000000d0a1', 1, 'r/a/v1.pdf', 'application/pdf', 100, :'a'),
       ('00000000-0000-4000-d000-0000000000b1', '00000000-0000-4000-d000-00000000d0b1', 1, 'r/b/v1.pdf', 'application/pdf', 100, :'b');
insert into public.compliance_items (employee_id, item, status) values
  (:'a', 'identity', 'requires_review'), (:'a', 'tax_residency', 'pending'), (:'b', 'identity', 'pending');
insert into public.ip_contributions (id, employee_id, contributed_on, project, component, description, created_by) values
  ('00000000-0000-4000-d000-0000000001a1', :'a', '2026-11-01', 'P', 'C', 'Reviewed work', :'a'),
  ('00000000-0000-4000-d000-0000000001a2', :'a', '2026-11-02', 'P', 'C', 'Open work', :'a'),
  ('00000000-0000-4000-d000-0000000001b1', :'b', '2026-11-02', 'P', 'C', 'B work', :'b');
update public.ip_contributions set reviewed_by = :'adm', reviewed_at = now() where id = '00000000-0000-4000-d000-0000000001a1';
insert into public.access_grants (employee_id, system, granted_by) values (:'a', 'github', :'adm'), (:'b', 'figma', :'adm');
insert into public.org_compliance_assessments (topic, status) values ('gst', 'pending');
reset role;

-- Checklist integrity.
select throws_ok($$update public.compliance_items set status = 'completed' where item = 'tax_residency'$$,
  '23514', null, 'completed without evidence or a confirmer is refused');
select lives_ok($$update public.compliance_items set status = 'completed', confirmed_by = (select id from public.app_users where username = 'P5RAdmin')
  where item = 'tax_residency'$$, 'completed with a confirmer is allowed');
select throws_ok($$insert into public.compliance_items (employee_id, item) select employee_id, item from public.compliance_items where item = 'identity' limit 1$$,
  '23505', null, 'one row per employee and item');

-- Nightly sweep.
update public.compliance_items set expires_on = '2020-01-01' where item = 'tax_residency';
select throws_ok($$set local role authenticated; select public.expire_compliance_items()$$, '42501', null, 'only the service role runs the sweep');
reset role;
set local role service_role;
select is(public.expire_compliance_items(), 1, 'the sweep expires one completed item past its date');
reset role;
select is((select status::text from public.compliance_items where item = 'tax_residency'), 'expired', 'and marks it expired');

-- Access register integrity.
select throws_ok(format($$insert into public.access_grants (employee_id, system, production_patient_data, justification, granted_by)
  values (%L, 'github', true, 'too short', %L)$$, :'a', :'adm'), '23514', null, 'patient data access needs a 20+ character justification');
select lives_ok(format($$insert into public.access_grants (employee_id, system, production_patient_data, justification, granted_by)
  values (%L, 'dev_infrastructure', true, 'Needed to debug the claims import in production', %L)$$, :'a', :'adm'), 'a real justification is accepted');

-- IP register integrity.
select throws_ok(format($$insert into public.ip_contributions (employee_id, contributed_on, project, component, description, "references", created_by)
  values (%L, '2026-11-03', 'P', 'C', 'Some description', array['http://x.test'], %L)$$, :'a', :'a'), '23514', null, 'references must be https URLs');

-- Contractor A.
select tests.authenticate_as(:'a');
select is((select count(*)::int from public.compliance_items), 2, 'A reads only A''s checklist');
select is((select count(*)::int from public.access_grants), 2, 'A reads only A''s access rows');
select throws_ok(format($$insert into public.access_grants (employee_id, system, granted_by) values (%L, 'github', %L)$$, :'a', :'a'),
  '42501', null, 'a contractor cannot insert an access grant');
update public.compliance_items set status = 'not_applicable';
select is((select count(*)::int from public.org_compliance_assessments), 0, 'an employee cannot read organisation assessments');
update public.ip_contributions set description = 'Edited by A' where id = '00000000-0000-4000-d000-0000000001a1';
update public.ip_contributions set description = 'Edited by A' where id = '00000000-0000-4000-d000-0000000001a2';
update public.ip_contributions set description = 'Edited by A' where id = '00000000-0000-4000-d000-0000000001b1';
select tests.clear_authentication();
select is((select count(*)::int from public.compliance_items where status = 'not_applicable'), 0, 'a contractor cannot update the checklist directly');
select is((select string_agg(description, ',' order by id) from public.ip_contributions where id::text like '%0001a%' or id::text like '%0001b%'),
  'Reviewed work,Edited by A,B work', 'a contractor edits only their own unreviewed row');

select tests.authenticate_as(:'a');
select lives_ok($$select public.submit_compliance_evidence('identity', '00000000-0000-4000-d000-0000000000a1')$$, 'A attaches evidence to a requested item');
select throws_ok($$select public.submit_compliance_evidence('identity', '00000000-0000-4000-d000-0000000000b1')$$,
  '42501', null, 'A cannot attach someone else''s file');
select tests.clear_authentication();

-- Admin.
select tests.authenticate_as(:'adm', 'aal2');
select is((select count(*)::int from public.org_compliance_assessments), 1, 'an admin reads organisation assessments');
select tests.clear_authentication();

select * from finish();
rollback;

begin;
select plan(12);

select tests.create_user('p5ga@t.test', 'employee', 'active', 'P5GA') as a \gset
select tests.create_user('p5gb@t.test', 'employee', 'active', 'P5GB') as b \gset
select tests.create_user('p5gadm@t.test', 'admin', 'active', 'P5GAdmin') as adm \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date, engagement_type)
select u, c, 'Dev', d.id, '2026-01-01', 'contractor'
  from public.departments d, (values (:'a'::uuid, 'TST6001'), (:'b'::uuid, 'TST6002')) v(u, c)
 where lower(d.name) = 'development';

-- A has an issued offer letter and an issued contractor agreement; B has an issued contractor agreement.
insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by)
values ('00000000-0000-4000-c000-00000000d0a1', :'a', 'contractor_agreement', 'ICA', true, :'adm'),
       ('00000000-0000-4000-c000-00000000d0b1', :'b', 'contractor_agreement', 'ICA', true, :'adm'),
       ('00000000-0000-4000-c000-00000000d0a2', :'a', 'signed_agreement', 'Signed ICA', true, :'a');
insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
values ('00000000-0000-4000-c000-0000000000a1', '00000000-0000-4000-c000-00000000d0a1', 1, 'g/a/ica/v1.pdf', 'application/pdf', 2000, :'adm'),
       ('00000000-0000-4000-c000-0000000000b1', '00000000-0000-4000-c000-00000000d0b1', 1, 'g/b/ica/v1.pdf', 'application/pdf', 2000, :'adm'),
       ('00000000-0000-4000-c000-0000000000a2', '00000000-0000-4000-c000-00000000d0a2', 1, 'g/a/signed/v1.pdf', 'application/pdf', 2000, :'a');
insert into public.offer_letters (id, employee_id, status, created_by)
values ('00000000-0000-4000-c000-0000000000fa', :'a', 'draft', :'adm');
insert into public.offer_letters (id, employee_id, status, created_by, agreement_type, title)
values ('00000000-0000-4000-c000-0000000000fc', :'a', 'draft', :'adm', 'independent_contractor_agreement', 'ICA'),
       ('00000000-0000-4000-c000-0000000000fb', :'b', 'draft', :'adm', 'independent_contractor_agreement', 'ICA');
insert into public.offer_letter_versions (id, offer_id, version_no, body_md, document_version_id, issued_by, checksum)
values ('00000000-0000-4000-c000-0000000001c1', '00000000-0000-4000-c000-0000000000fc', 1, '# ICA A',
        '00000000-0000-4000-c000-0000000000a1', :'adm', 'abc123'),
       ('00000000-0000-4000-c000-0000000001b1', '00000000-0000-4000-c000-0000000000fb', 1, '# ICA B',
        '00000000-0000-4000-c000-0000000000b1', :'adm', 'def456');
update public.offer_letters set status = 'issued', current_version_id = '00000000-0000-4000-c000-0000000001c1'
 where id = '00000000-0000-4000-c000-0000000000fc';
update public.offer_letters set status = 'issued', current_version_id = '00000000-0000-4000-c000-0000000001b1'
 where id = '00000000-0000-4000-c000-0000000000fb';
reset role;

select is((select agreement_type::text from public.offer_letters where id = '00000000-0000-4000-c000-0000000000fa'),
  'offer_letter', 'an offer row without a type defaults to offer_letter');

-- One default per agreement type.
select throws_ok($$insert into public.offer_letter_templates (name, body_md, is_default) values ('Second default offer', 'x', true)$$,
  '23505', null, 'two defaults for the same type are refused');
update public.offer_letter_templates set is_default = false where agreement_type in ('nda', 'ip_assignment');
select lives_ok($$insert into public.offer_letter_templates (name, body_md, agreement_type, is_default) values
  ('T NDA default', 'x', 'nda', true), ('T IP default', 'x', 'ip_assignment', true)$$,
  'defaults for different types are allowed');
select throws_ok($$insert into public.offer_letter_templates (name, body_md, agreement_type, is_default)
  values ('T NDA second default', 'x', 'nda', true)$$, '23505', null, 'a second default of the same type is refused');

-- A new version needs a checksum.
set local role service_role;
select throws_ok($$insert into public.offer_letter_versions (offer_id, version_no, body_md, document_version_id, issued_by)
  values ('00000000-0000-4000-c000-0000000000fc', 2, 'x', '00000000-0000-4000-c000-0000000000a1', gen_random_uuid())$$,
  '23514', null, 'a version without a checksum is refused');
reset role;

-- Isolation: A reads only A's agreements.
select tests.authenticate_as(:'a'::uuid);
select is((select count(*) from public.offer_letters where employee_id = :'b'), 0::bigint, 'A cannot read B''s agreement');
select is((select count(*) from public.offer_letter_versions where offer_id = '00000000-0000-4000-c000-0000000000fb'), 0::bigint,
  'A cannot read B''s agreement versions');
-- A cannot attach a signed copy to B's agreement.
select throws_ok($$select public.attach_signed_copy('00000000-0000-4000-c000-0000000000fb', '00000000-0000-4000-c000-0000000000a2')$$,
  '42501', null, 'another employee cannot attach a signed copy');
-- A can on their own.
select lives_ok($$select public.attach_signed_copy('00000000-0000-4000-c000-0000000000fc', '00000000-0000-4000-c000-0000000000a2')$$,
  'the owner attaches a signed copy');
select tests.clear_authentication();

-- After acceptance the issued version stays frozen but the signed copy can still change.
select tests.authenticate_as(:'a'::uuid);
select public.respond_to_offer('00000000-0000-4000-c000-0000000000fc', '00000000-0000-4000-c000-0000000001c1', true);
select tests.clear_authentication();
select throws_ok($$update public.offer_letter_versions set body_md = 'changed' where id = '00000000-0000-4000-c000-0000000001c1'$$,
  'P0001', null, 'an accepted version''s body cannot change');
select throws_ok($$update public.offer_letter_versions set checksum = 'zzz' where id = '00000000-0000-4000-c000-0000000001c1'$$,
  'P0001', null, 'an accepted version''s checksum cannot change');

select tests.authenticate_as(:'a'::uuid);
select lives_ok($$select public.attach_signed_copy('00000000-0000-4000-c000-0000000000fc', '00000000-0000-4000-c000-0000000000a2')$$,
  'a signed copy can still be attached after acceptance');
select tests.clear_authentication();

select * from finish();
rollback;

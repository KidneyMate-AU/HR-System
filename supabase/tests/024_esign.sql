begin;
select plan(13);

select tests.create_user('esa@t.test', 'employee', 'active', 'Esign Alpha') as a \gset
select tests.create_user('esb@t.test', 'employee', 'active', 'Esign Beta') as b \gset
select tests.create_user('esadm@t.test', 'admin', 'active', 'Esign Admin') as adm \gset
insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date, engagement_type)
select u, c, 'Dev', d.id, '2026-01-01', 'contractor'
  from public.departments d, (values (:'a'::uuid, 'TST2401'), (:'b'::uuid, 'TST2402')) v(u, c)
 where lower(d.name) = 'development';
insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by)
values ('00000000-0000-4000-e000-00000000d0a1', :'a', 'contractor_agreement', 'ICA', true, :'adm');
insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
values ('00000000-0000-4000-e000-0000000000a1', '00000000-0000-4000-e000-00000000d0a1', 1, 'e/a/ica/v1.pdf', 'application/pdf', 2000, :'adm'),
       ('00000000-0000-4000-e000-0000000000a2', '00000000-0000-4000-e000-00000000d0a1', 2, 'e/a/ica/v2.pdf', 'application/pdf', 2000, :'adm');
insert into public.offer_letters (id, employee_id, status, created_by, agreement_type, title)
values ('00000000-0000-4000-e000-0000000000fa', :'a', 'draft', :'adm', 'independent_contractor_agreement', 'ICA');
insert into public.offer_letter_versions (id, offer_id, version_no, body_md, document_version_id, issued_by, checksum)
values ('00000000-0000-4000-e000-0000000001a1', '00000000-0000-4000-e000-0000000000fa', 1, '# ICA', '00000000-0000-4000-e000-0000000000a1', :'adm', 'abc123'),
       ('00000000-0000-4000-e000-0000000001a2', '00000000-0000-4000-e000-0000000000fa', 2, '# ICA 2', '00000000-0000-4000-e000-0000000000a2', :'adm', 'abc456');
update public.offer_letters set status = 'issued', current_version_id = '00000000-0000-4000-e000-0000000001a2'
 where id = '00000000-0000-4000-e000-0000000000fa';
reset role;

select set_config('t.png', replace(encode('\x89504e470d0a1a0a'::bytea || decode(repeat('00', 300), 'hex'), 'base64'), E'\n', ''), false);

-- Another employee cannot sign A's offer.
select tests.authenticate_as(:'b'::uuid);
select throws_ok($$select public.sign_offer('00000000-0000-4000-e000-0000000000fa', '00000000-0000-4000-e000-0000000001a2', 'Esign Alpha', current_setting('t.png'), '1.2.3.4', 'ua')$$,
  '42501', null, 'another user cannot sign');
select tests.clear_authentication();

select tests.authenticate_as(:'a'::uuid);
select throws_ok($$select public.sign_offer('00000000-0000-4000-e000-0000000000fa', '00000000-0000-4000-e000-0000000001a2', 'Someone Else', current_setting('t.png'), '1.2.3.4', 'ua')$$,
  '22023', 'Type your full legal name exactly as shown', 'a wrong name is refused');
select throws_ok($$select public.sign_offer('00000000-0000-4000-e000-0000000000fa', '00000000-0000-4000-e000-0000000001a1', 'Esign Alpha', current_setting('t.png'), '1.2.3.4', 'ua')$$,
  'P0001', null, 'a non-current version is refused');
select throws_ok($$select public.sign_offer('00000000-0000-4000-e000-0000000000fa', '00000000-0000-4000-e000-0000000001a2', 'Esign Alpha', 'not-a-png', '1.2.3.4', 'ua')$$,
  '22023', null, 'an invalid signature is refused');

select lives_ok($$select public.sign_offer('00000000-0000-4000-e000-0000000000fa', '00000000-0000-4000-e000-0000000001a2', '  esign ALPHA ', current_setting('t.png'), '1.2.3.4', 'ua')$$,
  'the owner signs with their name in any case');
select is((select status::text from public.offer_letters where id = '00000000-0000-4000-e000-0000000000fa'), 'accepted', 'signing accepts the offer');
select is((select count(*) from public.offer_signatures where offer_id = '00000000-0000-4000-e000-0000000000fa'), 1::bigint, 'one signature exists');
select is(
  (select public.sign_offer('00000000-0000-4000-e000-0000000000fa', '00000000-0000-4000-e000-0000000001a2', 'Esign Alpha', current_setting('t.png'), '1.2.3.4', 'ua')),
  (select id from public.offer_signatures where offer_id = '00000000-0000-4000-e000-0000000000fa'),
  'signing again returns the same id');

select throws_ok($$update public.offer_signatures set typed_name = 'Hacked'$$, '42501', null, 'the signer cannot update a signature');
select throws_ok($$delete from public.offer_signatures$$, '42501', null, 'the signer cannot delete a signature');
select tests.clear_authentication();

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select is((select count(*) from public.offer_signatures), 1::bigint, 'an admin can read signatures');
select tests.clear_authentication();

select tests.authenticate_as(:'b'::uuid);
select is((select count(*) from public.offer_signatures), 0::bigint, 'another employee cannot read the signature');
select tests.clear_authentication();

select is((select count(*) from public.audit_log where entity_type = 'offer_signatures' and changes::text like '%signature_png%'), 0::bigint,
  'the drawn signature never reaches the audit log');
select * from finish();
rollback;

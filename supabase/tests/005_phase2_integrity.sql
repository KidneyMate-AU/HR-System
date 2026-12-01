begin;
select plan(48);

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
select tests.create_user('p2ia@t.test', 'employee', 'active', 'IntegrityAlpha') as a \gset
select tests.create_user('p2io@t.test', 'employee', 'onboarding', 'IntegrityOnboarding') as o \gset
select tests.create_user('p2iadm@t.test', 'admin', 'active', 'IntegrityBoss') as adm \gset

insert into public.departments (name) values ('Development') on conflict do nothing;
set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select v.id, v.code, 'Dev', d.id, '2026-01-01'
  from (values (:'a'::uuid, 'TST201'), (:'o'::uuid, 'TST202')) v (id, code)
 cross join (select id from public.departments where lower(name) = 'development') d;
reset role;

-- A: an offer-letter document with one version, an NDA with one version, and an issued offer.
insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by)
values ('00000000-0000-4000-b000-00000000d0a1', :'a', 'offer_letter', 'Offer letter', true, :'adm'),
       ('00000000-0000-4000-b000-00000000d0a2', :'a', 'nda', 'NDA', true, :'adm');
insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
values ('00000000-0000-4000-b000-0000000000a1', '00000000-0000-4000-b000-00000000d0a1', 1, 'i/a/offer/v1.pdf', 'application/pdf', 2000, :'adm'),
       ('00000000-0000-4000-b000-0000000000a2', '00000000-0000-4000-b000-00000000d0a2', 1, 'i/a/nda/v1.pdf', 'application/pdf', 2000, :'adm');

insert into public.offer_letters (id, employee_id, status, created_by)
values ('00000000-0000-4000-b000-0000000000fa', :'a', 'draft', :'adm'),
       ('00000000-0000-4000-b000-0000000000fb', :'a', 'draft', :'adm');
insert into public.offer_letter_versions (id, offer_id, version_no, body_md, document_version_id, issued_by, checksum)
values ('00000000-0000-4000-b000-0000000001a1', '00000000-0000-4000-b000-0000000000fa', 1, '# Offer v1',
        '00000000-0000-4000-b000-0000000000a1', :'adm', 'test-checksum'),
       ('00000000-0000-4000-b000-0000000001b1', '00000000-0000-4000-b000-0000000000fb', 1, '# Other offer v1',
        '00000000-0000-4000-b000-0000000000a1', :'adm', 'test-checksum');
update public.offer_letters set status = 'issued', current_version_id = '00000000-0000-4000-b000-0000000001a1'
 where id = '00000000-0000-4000-b000-0000000000fa';
insert into public.offer_letter_drafts (offer_id, body_md, updated_by)
values ('00000000-0000-4000-b000-0000000000fa', '# Offer v1', :'adm');

-- ---------------------------------------------------------------------------
-- 1. Draft offer text is admin-only
-- ---------------------------------------------------------------------------
select hasnt_column('public', 'offer_letters', 'draft_body_md', 'offer_letters.draft_body_md is gone');
select ok((select relrowsecurity from pg_class where oid = 'public.offer_letter_drafts'::regclass),
  'RLS is enabled on offer_letter_drafts');

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select lives_ok(
  $$update public.offer_letter_drafts set body_md = '# Offer v2 (secret raise)'
     where offer_id = '00000000-0000-4000-b000-0000000000fa'$$,
  'admin at aal2 updates the draft of an issued offer');
select is((select body_md from public.offer_letter_drafts where offer_id = '00000000-0000-4000-b000-0000000000fa'),
  '# Offer v2 (secret raise)', 'admin reads the draft');
select tests.clear_authentication();
select is(
  (select count(*) from public.audit_log where entity_type = 'offer_letter_drafts'
      and entity_id = '00000000-0000-4000-b000-0000000000fa' and action = 'UPDATE' and actor_id = :'adm'::uuid),
  1::bigint, 'draft updates are audited under the offer id');

select tests.authenticate_as(:'a'::uuid);
select is((select count(*) from public.offer_letters where id = '00000000-0000-4000-b000-0000000000fa'), 1::bigint,
  'A sees their issued offer');
select is((select count(*) from public.offer_letter_drafts), 0::bigint, 'A sees no offer drafts');
select throws_ok($$select draft_body_md from public.offer_letters$$, '42703', null,
  'A cannot select a draft_body_md column at all');
select throws_ok(
  $$insert into public.offer_letter_drafts (offer_id, body_md) values ('00000000-0000-4000-b000-0000000000fb', 'x')$$,
  '42501', null, 'A cannot insert drafts');
with u as (update public.offer_letter_drafts set body_md = 'x' returning 1)
select is((select count(*) from u), 0::bigint, 'A cannot update drafts');
select tests.clear_authentication();

select tests.authenticate_as(:'adm'::uuid, 'aal1');
select is((select count(*) from public.offer_letter_drafts), 0::bigint, 'admin at aal1 sees no drafts');
select tests.clear_authentication();

set local role anon;
select throws_ok($$select * from public.offer_letter_drafts$$, '42501', null, 'anon cannot read drafts');
reset role;

select throws_ok(
  format($$insert into public.offer_letter_drafts (offer_id, body_md) values ('00000000-0000-4000-b000-0000000000fb', %L)$$,
         repeat('x', 20001)),
  '23514', null, 'draft bodies are capped at 20 000 characters');

-- ---------------------------------------------------------------------------
-- 2. Offer responses are recorded only by respond_to_offer
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok(
  $$update public.offer_letters set status = 'accepted', responded_version_id = current_version_id, responded_at = now()
     where id = '00000000-0000-4000-b000-0000000000fa'$$,
  '42501', null, 'an aal2 admin cannot record an acceptance directly');
select throws_ok(
  $$update public.offer_letters set responded_at = now() where id = '00000000-0000-4000-b000-0000000000fa'$$,
  '42501', null, 'an aal2 admin cannot set responded_at directly');
select tests.clear_authentication();

set local role service_role;
select throws_ok(
  $$update public.offer_letters set status = 'declined', responded_version_id = current_version_id, responded_at = now()
     where id = '00000000-0000-4000-b000-0000000000fa'$$,
  '42501', null, 'the service role cannot record a response directly');
select throws_ok(
  $$insert into public.offer_letters (employee_id, status, current_version_id, responded_version_id, responded_at, created_by)
    select employee_id, 'accepted', current_version_id, current_version_id, now(), created_by
      from public.offer_letters where id = '00000000-0000-4000-b000-0000000000fa'$$,
  '42501', null, 'the service role cannot insert an answered offer');
reset role;

select throws_ok(
  $$update public.offer_letters set status = 'accepted', responded_version_id = current_version_id, responded_at = now()
     where id = '00000000-0000-4000-b000-0000000000fa'$$,
  '42501', null, 'even postgres cannot record a response outside respond_to_offer');

select throws_ok(
  format($$insert into public.offer_letters (employee_id, status, created_by) values (%L, 'issued', %L)$$, :'a', :'adm'),
  '23514', null, 'an issued offer must have a current version');

select tests.authenticate_as(:'a'::uuid);
select lives_ok(
  $$select public.respond_to_offer('00000000-0000-4000-b000-0000000000fa', '00000000-0000-4000-b000-0000000001a1', true)$$,
  'respond_to_offer still records an acceptance');
select is(coalesce(current_setting('app.offer_response', true), ''), '',
  'respond_to_offer clears its response marker afterwards');
select results_eq(
  $$select status::text, responded_version_id, responded_at is not null from public.offer_letters
     where id = '00000000-0000-4000-b000-0000000000fa'$$,
  $$values ('accepted'::text, '00000000-0000-4000-b000-0000000001a1'::uuid, true)$$,
  'the acceptance is stored with its version and time');
select tests.clear_authentication();

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok(
  $$update public.offer_letters set status = 'issued', responded_version_id = null, responded_at = null
     where id = '00000000-0000-4000-b000-0000000000fa'$$,
  'P0001', 'This offer has already been answered.', 'an admin cannot reset an answered offer');
select throws_ok(
  $$update public.offer_letters set created_by = auth.uid() where id = '00000000-0000-4000-b000-0000000000fa'$$,
  'P0001', 'This offer has already been answered.', 'an answered offer cannot be updated at all');
select tests.clear_authentication();

set local role service_role;
select throws_ok(
  $$update public.offer_letters set status = 'issued', responded_version_id = null, responded_at = null
     where id = '00000000-0000-4000-b000-0000000000fa'$$,
  'P0001', 'This offer has already been answered.', 'the service role cannot reset an answered offer');
reset role;

select results_eq(
  $$select status::text, responded_version_id from public.offer_letters where id = '00000000-0000-4000-b000-0000000000fa'$$,
  $$values ('accepted'::text, '00000000-0000-4000-b000-0000000001a1'::uuid)$$,
  'the acceptance survives every attempt to change it');

-- ---------------------------------------------------------------------------
-- 3. No admin deletes on offers or offer templates
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok($$delete from public.offer_letters where id = '00000000-0000-4000-b000-0000000000fb'$$,
  '42501', null, 'admin cannot delete offers');
select throws_ok($$delete from public.offer_letter_templates$$, '42501', null, 'admin cannot delete offer templates');
select throws_ok($$delete from public.offer_letter_drafts$$, '42501', null, 'admin cannot delete offer drafts');
select tests.clear_authentication();
select is(
  (select count(*) from pg_policies where schemaname = 'public' and cmd = 'DELETE'
      and tablename in ('offer_letters', 'offer_letter_templates', 'offer_letter_drafts')),
  0::bigint, 'no delete policies on offers, drafts or offer templates');

-- ---------------------------------------------------------------------------
-- 4. Version pointers stay within their parent
-- ---------------------------------------------------------------------------
set constraints all immediate;
select throws_ok(
  $$update public.employee_documents set current_version_id = '00000000-0000-4000-b000-0000000000a2'
     where id = '00000000-0000-4000-b000-00000000d0a1'$$,
  '23503', null, 'a document cannot point at another document''s version');
select lives_ok(
  $$update public.employee_documents set current_version_id = '00000000-0000-4000-b000-0000000000a1'
     where id = '00000000-0000-4000-b000-00000000d0a1'$$,
  'a document can point at its own version');
select throws_ok(
  $$update public.offer_letters set status = 'issued', current_version_id = '00000000-0000-4000-b000-0000000001a1'
     where id = '00000000-0000-4000-b000-0000000000fb'$$,
  '23503', null, 'an offer cannot point at another offer''s version');
select lives_ok(
  $$update public.offer_letters set status = 'issued', current_version_id = '00000000-0000-4000-b000-0000000001b1'
     where id = '00000000-0000-4000-b000-0000000000fb'$$,
  'an offer can point at its own version');
set constraints all deferred;

-- ---------------------------------------------------------------------------
-- 6. Onboarding draft: whitelist at save time, no audit flood
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'o'::uuid);
select throws_ok($$select public.save_onboarding_draft('{"phone":"1","compensation_amount":"99"}')$$,
  '22023', 'field not editable', 'an unknown key is refused when the draft is saved');
select throws_ok($$select public.save_onboarding_draft('{"phone": 5}')$$, '22023', null,
  'a non-string draft value is refused when the draft is saved');
select lives_ok($$select public.save_onboarding_draft('{"phone":"+61 4","linkedin_url":"htt"}')$$,
  'a partial draft with half-typed values saves');
select lives_ok($$select public.save_onboarding_draft('{"phone":"+61 400 000 001","linkedin_url":null}')$$,
  'the draft autosaves again');
select tests.clear_authentication();
select is((select onboarding_draft ->> 'phone' from public.employees where id = :'o'::uuid), '+61 400 000 001',
  'the latest draft is stored');
select is(
  (select count(*) from public.audit_log where entity_type = 'employees' and entity_id = :'o'
      and action = 'UPDATE'),
  0::bigint, 'draft autosaves write no audit rows');

update public.employees set phone = '+61 400 000 002', onboarding_draft = '{"city":"Perth"}' where id = :'o'::uuid;
select is(
  (select count(*) from public.audit_log where entity_type = 'employees' and entity_id = :'o' and action = 'UPDATE'
      and changes -> 'new' ->> 'phone' = '+61 400 000 002'
      and not (changes -> 'new' ? 'onboarding_draft') and not (changes -> 'old' ? 'onboarding_draft')),
  1::bigint, 'other employee changes are audited without the draft');
select is(
  (select count(*) from public.audit_log where entity_type = 'employees' and entity_id = :'o'
      and (changes -> 'new' ? 'onboarding_draft' or changes -> 'old' ? 'onboarding_draft')),
  0::bigint, 'the draft never appears in the employees audit trail');

-- ---------------------------------------------------------------------------
-- 7. Template length checks
-- ---------------------------------------------------------------------------
select throws_ok($$update public.email_templates set subject = '' where key = 'password_reset'$$,
  '23514', null, 'email subject must not be empty');
select throws_ok(format($$update public.email_templates set subject = %L where key = 'password_reset'$$, repeat('s', 201)),
  '23514', null, 'email subject is capped at 200 characters');
select throws_ok(format($$update public.email_templates set body_md = %L where key = 'password_reset'$$, repeat('b', 10001)),
  '23514', null, 'email body is capped at 10 000 characters');
select throws_ok(format($$insert into public.offer_letter_templates (name, body_md) values (%L, 'x')$$, repeat('n', 121)),
  '23514', null, 'offer template name is capped at 120 characters');
select throws_ok($$insert into public.offer_letter_templates (name, body_md) values ('', 'x')$$,
  '23514', null, 'offer template name must not be empty');
select throws_ok(format($$insert into public.offer_letter_templates (name, body_md) values ('Long', %L)$$, repeat('b', 20001)),
  '23514', null, 'offer template body is capped at 20 000 characters');

select * from finish();
rollback;

begin;
select plan(73);

-- ---------------------------------------------------------------------------
-- Fixtures: users as postgres, employee rows under service_role
-- ---------------------------------------------------------------------------
select tests.create_user('p2a@t.test', 'employee', 'active', 'PhaseTwoAlpha') as a \gset
select tests.create_user('p2b@t.test', 'employee', 'active', 'PhaseTwoBeta') as b \gset
select tests.create_user('p2s@t.test', 'employee', 'suspended', 'PhaseTwoSuspended') as s \gset
select tests.create_user('p2o@t.test', 'employee', 'onboarding', 'PhaseTwoOnboarding') as o \gset
select tests.create_user('p2adm@t.test', 'admin', 'active', 'PhaseTwoBoss') as adm \gset

insert into public.departments (name) values ('Development') on conflict do nothing;

set local role service_role;
insert into public.employees (id, employee_code, job_title, department_id, start_date)
select v.id, v.code, 'Dev', d.id, '2026-01-01'
  from (values (:'a'::uuid, 'TST101'), (:'b'::uuid, 'TST102'),
               (:'s'::uuid, 'TST103'), (:'o'::uuid, 'TST104')) v (id, code)
 cross join (select id from public.departments where lower(name) = 'development') d;
reset role;

-- Documents: A has one hidden document, B has one visible document.
insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by)
values ('00000000-0000-4000-a000-00000000d0a1', :'a', 'nda', 'A NDA', false, :'adm'),
       ('00000000-0000-4000-a000-00000000d0b1', :'b', 'nda', 'B NDA', true, :'adm');
insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
values ('00000000-0000-4000-a000-0000000000a1', '00000000-0000-4000-a000-00000000d0a1', 1, 'a/nda/v1.pdf', 'application/pdf', 100, :'adm'),
       ('00000000-0000-4000-a000-0000000000b1', '00000000-0000-4000-a000-00000000d0b1', 1, 'b/nda/v1.pdf', 'application/pdf', 100, :'adm');
update public.employee_documents set current_version_id = '00000000-0000-4000-a000-0000000000a1'
 where id = '00000000-0000-4000-a000-00000000d0a1';
update public.employee_documents set current_version_id = '00000000-0000-4000-a000-0000000000b1'
 where id = '00000000-0000-4000-a000-00000000d0b1';

-- Offer-letter documents (one per offer) with two PDF versions for A, one for B.
insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by)
values ('00000000-0000-4000-a000-00000000d0a2', :'a', 'offer_letter', 'Offer letter', true, :'adm'),
       ('00000000-0000-4000-a000-00000000d0b2', :'b', 'offer_letter', 'Offer letter', true, :'adm');
insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
values ('00000000-0000-4000-a000-0000000000a2', '00000000-0000-4000-a000-00000000d0a2', 1, 'a/offer/v1.pdf', 'application/pdf', 2000, :'adm'),
       ('00000000-0000-4000-a000-0000000000a3', '00000000-0000-4000-a000-00000000d0a2', 2, 'a/offer/v2.pdf', 'application/pdf', 2000, :'adm'),
       ('00000000-0000-4000-a000-0000000000b2', '00000000-0000-4000-a000-00000000d0b2', 1, 'b/offer/v1.pdf', 'application/pdf', 2000, :'adm');

-- A's offer starts as a draft; B's offer is issued.
insert into public.offer_letters (id, employee_id, status, created_by)
values ('00000000-0000-4000-a000-0000000000fa', :'a', 'draft', :'adm'),
       ('00000000-0000-4000-a000-0000000000fb', :'b', 'draft', :'adm');
insert into public.offer_letter_versions (id, offer_id, version_no, body_md, document_version_id, issued_by, checksum)
values ('00000000-0000-4000-a000-0000000001b1', '00000000-0000-4000-a000-0000000000fb', 1, '# Offer B',
        '00000000-0000-4000-a000-0000000000b2', :'adm', 'test-checksum');
update public.offer_letters set status = 'issued', current_version_id = '00000000-0000-4000-a000-0000000001b1'
 where id = '00000000-0000-4000-a000-0000000000fb';

-- ---------------------------------------------------------------------------
-- Schema shape
-- ---------------------------------------------------------------------------
select enum_has_labels('public', 'employment_type',
  array['full_time', 'part_time', 'casual', 'contractor', 'intern'], 'employment_type labels');
select enum_has_labels('public', 'compensation_period', array['hourly', 'monthly', 'annual'],
  'compensation_period labels');
select enum_has_labels('public', 'document_type',
  array['resume', 'offer_letter', 'employment_agreement', 'contractor_agreement', 'nda', 'identification', 'other',
         'signed_agreement', 'invoice', 'service_statement', 'payment_confirmation', 'transfer_receipt',
         'compliance_evidence', 'reimbursement_receipt'],
  'document_type labels');
select enum_has_labels('public', 'offer_status', array['draft', 'issued', 'accepted', 'declined'], 'offer_status labels');
select enum_has_labels('public', 'token_kind', array['activation', 'password_reset'], 'token_kind labels');
select has_column('public', 'app_users', 'status_before_suspension', 'app_users.status_before_suspension exists');
select col_default_is('public', 'employees', 'compensation_currency', 'AUD'::bpchar, 'compensation_currency defaults to AUD');
select throws_ok($$update public.employees set weekly_hours = 169 where employee_code = 'TST101'$$,
  '23514', null, 'weekly_hours is capped at 168');
select throws_ok($$update public.employees set compensation_currency = 'aud' where employee_code = 'TST101'$$,
  '23514', null, 'compensation_currency must be 3 upper-case letters');

select ok(
  (select bool_and(c.relrowsecurity) from pg_class c
    where c.oid in ('public.auth_tokens'::regclass, 'public.employee_documents'::regclass,
                    'public.employee_document_versions'::regclass, 'public.offer_letter_templates'::regclass,
                    'public.offer_letters'::regclass, 'public.offer_letter_versions'::regclass,
                    'public.email_templates'::regclass)),
  'RLS is enabled on every Phase 2 table');

select is(
  (select array_agg(c.relname::text order by c.relname) from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where t.tgname = 'audit_row_change' and c.relnamespace = 'public'::regnamespace
      and c.relname in ('auth_tokens', 'employee_documents', 'employee_document_versions',
                        'offer_letter_templates', 'offer_letters', 'offer_letter_versions', 'email_templates')),
  array['email_templates', 'employee_document_versions', 'employee_documents',
        'offer_letter_templates', 'offer_letter_versions', 'offer_letters'],
  'audit trigger is on every new HR table except auth_tokens');

-- ---------------------------------------------------------------------------
-- Seeds
-- ---------------------------------------------------------------------------
select is(
  (select array_agg(key order by key) from public.email_templates),
  array['account_activation', 'agreement_issued', 'offer_letter_issued', 'password_reset'],
  'the four email templates are seeded');
select is((select subject from public.email_templates where key = 'account_activation'),
  'Activate your {{org_name}} account', 'account_activation subject seeded verbatim');
select is((select body_md from public.email_templates where key = 'password_reset'),
  E'Hi {{employee_name}},\n\nYour administrator has issued a password reset. Set a new password within {{expires_in}}:\n\n{{reset_link}}',
  'password_reset body seeded verbatim');
select is(
  (select count(*) from public.offer_letter_templates where name = 'Standard offer' and is_default),
  1::bigint, 'the default Standard offer template is seeded');
select ok(
  (select body_md like E'# Offer of Employment\n\n{{offer_date}}\n\n%{{signatory_title}}\n{{company_name}}'
     from public.offer_letter_templates where name = 'Standard offer'),
  'Standard offer body starts and ends as specified');
select throws_ok(
  $$insert into public.offer_letter_templates (name, body_md, is_default) values ('Second', 'x', true)$$,
  '23505', null, 'only one offer template can be the default');

-- ---------------------------------------------------------------------------
-- Storage buckets
-- ---------------------------------------------------------------------------
select results_eq(
  $$select id, public, file_size_limit from storage.buckets where id in ('hr-documents', 'avatars') order by id$$,
  $$values ('avatars'::text, false, 2097152::bigint), ('hr-documents'::text, false, 10485760::bigint)$$,
  'hr-documents and avatars buckets are private with the exact size limits');
select is(
  (select allowed_mime_types from storage.buckets where id = 'hr-documents'),
  array['application/pdf', 'image/png', 'image/jpeg',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  'hr-documents allows exactly the four document MIME types');
select is((select allowed_mime_types from storage.buckets where id = 'avatars'),
  array['image/png', 'image/jpeg'], 'avatars allows png and jpeg only');
select is(
  (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
      and (roles && array['anon', 'authenticated', 'public']::name[])),
  0::bigint, 'no storage.objects policy grants anon or authenticated anything');

-- ---------------------------------------------------------------------------
-- auth_tokens and revoke_user_sessions: service role only
-- ---------------------------------------------------------------------------
insert into public.auth_tokens (user_id, kind, token_hash, expires_at)
values (:'a', 'activation', repeat('a', 64), now() + interval '72 hours');
select throws_ok(
  format($$insert into public.auth_tokens (user_id, kind, token_hash, expires_at)
           values (%L, 'activation', repeat('b', 64), now() + interval '72 hours')$$, :'a'),
  '23505', null, 'only one unused token of a kind per user');
update public.auth_tokens set used_at = now() where user_id = :'a';
select lives_ok(
  format($$insert into public.auth_tokens (user_id, kind, token_hash, expires_at)
           values (%L, 'activation', repeat('c', 64), now() + interval '72 hours')$$, :'a'),
  'a new token may be issued once the earlier one is used');

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok($$select * from public.auth_tokens$$, '42501', null, 'authenticated (even admin) cannot select auth_tokens');
select throws_ok(format($$select public.revoke_user_sessions(%L)$$, :'b'), '42501', null,
  'authenticated cannot execute revoke_user_sessions');
select tests.clear_authentication();
set local role anon;
select throws_ok($$select * from public.auth_tokens$$, '42501', null, 'anon cannot select auth_tokens');
reset role;

insert into auth.sessions (id, user_id, created_at, updated_at, aal)
values ('00000000-0000-4000-a000-00000000e5b1', :'b', now(), now(), 'aal1');
insert into auth.refresh_tokens (instance_id, token, user_id, revoked, created_at, updated_at, session_id)
values ('00000000-0000-0000-0000-000000000000', 'p2-refresh-b', :'b', false, now(), now(),
        '00000000-0000-4000-a000-00000000e5b1');
set local role service_role;
select lives_ok(format($$select public.revoke_user_sessions(%L)$$, :'b'), 'service_role can revoke sessions');
reset role;
select is((select count(*) from auth.sessions where user_id = :'b'::uuid), 0::bigint, 'B''s sessions are gone');
select is((select count(*) from auth.refresh_tokens where user_id = :'b'), 0::bigint, 'B''s refresh tokens are gone');

select ok(not has_function_privilege('anon', 'public.update_my_profile(jsonb)', 'execute'),
  'anon cannot execute update_my_profile');
select ok(not has_function_privilege('service_role', 'public.update_my_profile(jsonb)', 'execute'),
  'update_my_profile is granted only to authenticated');
select ok(has_function_privilege('authenticated', 'public.respond_to_offer(uuid, uuid, boolean)', 'execute'),
  'authenticated can execute respond_to_offer');

-- ---------------------------------------------------------------------------
-- Documents
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'a'::uuid);
select is(
  (select count(*) from public.employee_documents where id = '00000000-0000-4000-a000-00000000d0b1'),
  0::bigint, 'A cannot see B''s document even when it is visible to B');
select is(
  (select count(*) from public.employee_document_versions where document_id = '00000000-0000-4000-a000-00000000d0b1'),
  0::bigint, 'A cannot see B''s document versions');
select is(
  (select count(*) from public.employee_documents where id = '00000000-0000-4000-a000-00000000d0a1'),
  0::bigint, 'A cannot see their own hidden document');
select is(
  (select count(*) from public.employee_document_versions where document_id = '00000000-0000-4000-a000-00000000d0a1'),
  0::bigint, 'A cannot see versions of their own hidden document');
select throws_ok(
  format($$insert into public.employee_documents (employee_id, type, title) values (%L, 'resume', 'Mine')$$, :'a'),
  '42501', null, 'A cannot insert into employee_documents');
select throws_ok(
  $$insert into public.employee_document_versions (document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
    values ('00000000-0000-4000-a000-00000000d0a1', 9, 'x', 'application/pdf', 1, auth.uid())$$,
  '42501', null, 'A cannot insert document versions');
with u as (update public.employee_documents set visible_to_employee = true returning 1)
select is((select count(*) from u), 0::bigint, 'A cannot make documents visible');
select throws_ok($$delete from public.employee_documents$$, '42501', null, 'nobody deletes employee_documents through the API');
select tests.clear_authentication();

update public.employee_documents set visible_to_employee = true where id = '00000000-0000-4000-a000-00000000d0a1';
select tests.authenticate_as(:'a'::uuid);
select is(
  (select count(*) from public.employee_documents where id = '00000000-0000-4000-a000-00000000d0a1'),
  1::bigint, 'A sees their own document once it is visible');
select is(
  (select count(*) from public.employee_document_versions where document_id = '00000000-0000-4000-a000-00000000d0a1'),
  1::bigint, 'A sees the versions of their visible document');
select tests.clear_authentication();

select tests.authenticate_as(:'adm'::uuid, 'aal2');
select is((select count(*) from public.employee_documents where employee_id in (:'a', :'b')), 4::bigint,
  'admin at aal2 sees every document');
update public.employee_documents set title = 'A NDA (signed)' where id = '00000000-0000-4000-a000-00000000d0a1';
select tests.clear_authentication();
select is(
  (select count(*) from public.audit_log where entity_type = 'employee_documents'
      and entity_id = '00000000-0000-4000-a000-00000000d0a1' and actor_id = :'adm'::uuid and action = 'UPDATE'),
  1::bigint, 'document updates are audited with the actor');

select tests.authenticate_as(:'adm'::uuid, 'aal1');
select is((select count(*) from public.employee_documents), 0::bigint, 'admin at aal1 sees no documents');
select tests.clear_authentication();

-- ---------------------------------------------------------------------------
-- Templates are admin-only
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'a'::uuid);
select is((select count(*) from public.email_templates), 0::bigint, 'employee sees no email templates');
select is((select count(*) from public.offer_letter_templates), 0::bigint, 'employee sees no offer templates');
select tests.clear_authentication();
select tests.authenticate_as(:'adm'::uuid, 'aal2');
select throws_ok($$delete from public.email_templates$$, '42501', null, 'admin cannot delete email templates');
update public.email_templates set subject = 'Reset your password' where key = 'password_reset';
select tests.clear_authentication();
select is(
  (select count(*) from public.audit_log where entity_type = 'email_templates' and entity_id = 'password_reset'
      and actor_id = :'adm'::uuid and changes -> 'new' ->> 'subject' = 'Reset your password'),
  1::bigint, 'email template updates are audited under their key');

-- ---------------------------------------------------------------------------
-- Offers
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'a'::uuid);
select is((select count(*) from public.offer_letters), 0::bigint, 'A cannot see their draft offer (or B''s)');
select tests.clear_authentication();

insert into public.offer_letter_versions (id, offer_id, version_no, body_md, document_version_id, issued_by, checksum)
values ('00000000-0000-4000-a000-0000000001a1', '00000000-0000-4000-a000-0000000000fa', 1, '# Offer A v1',
        '00000000-0000-4000-a000-0000000000a2', :'adm', 'test-checksum'),
       ('00000000-0000-4000-a000-0000000001a2', '00000000-0000-4000-a000-0000000000fa', 2, '# Offer A v2',
        '00000000-0000-4000-a000-0000000000a3', :'adm', 'test-checksum');
update public.offer_letters set status = 'issued', current_version_id = '00000000-0000-4000-a000-0000000001a2'
 where id = '00000000-0000-4000-a000-0000000000fa';

select tests.authenticate_as(:'a'::uuid);
select is((select count(*) from public.offer_letters), 1::bigint, 'A sees their offer once it is issued');
select is((select count(*) from public.offer_letter_versions), 2::bigint, 'A sees only their own offer versions');
select throws_ok(
  $$select public.respond_to_offer('00000000-0000-4000-a000-0000000000fa', '00000000-0000-4000-a000-0000000001a1', true)$$,
  'P0001', 'This offer has been updated. Please review the latest version.',
  'responding to a stale version is refused');
select throws_ok(
  $$select public.respond_to_offer('00000000-0000-4000-a000-0000000000fb', '00000000-0000-4000-a000-0000000001b1', true)$$,
  '42501', null, 'A cannot respond to B''s offer');
select lives_ok(
  $$select public.respond_to_offer('00000000-0000-4000-a000-0000000000fa', '00000000-0000-4000-a000-0000000001a2', true)$$,
  'A accepts the current version');
select results_eq(
  $$select status::text, responded_version_id, responded_at is not null from public.offer_letters
     where id = '00000000-0000-4000-a000-0000000000fa'$$,
  $$values ('accepted'::text, '00000000-0000-4000-a000-0000000001a2'::uuid, true)$$,
  'the acceptance records the exact version and a timestamp');
select throws_ok(
  $$select public.respond_to_offer('00000000-0000-4000-a000-0000000000fa', '00000000-0000-4000-a000-0000000001a2', false)$$,
  'P0001', 'offer is not awaiting a response', 'an answered offer cannot be answered again');
with u as (update public.offer_letters set status = 'issued' returning 1)
select is((select count(*) from u), 0::bigint, 'A cannot update offers directly');
select tests.clear_authentication();

select results_eq(
  $$select status::text, responded_version_id is null from public.offer_letters
     where id = '00000000-0000-4000-a000-0000000000fb'$$,
  $$values ('issued'::text, true)$$,
  'B''s offer is unchanged');

-- ---------------------------------------------------------------------------
-- Profile self-service
-- ---------------------------------------------------------------------------
select tests.authenticate_as(:'a'::uuid);
select throws_ok($$select public.update_my_profile('{"compensation_amount": 1}')$$, '22023', 'field not editable',
  'compensation is not self-editable');
select lives_ok($$select public.update_my_profile('{"phone":"+61 400 000 000"}')$$, 'A updates their phone');
select throws_ok($$select public.update_my_profile('{"linkedin_url":"javascript:alert(1)"}')$$, '22023', null,
  'a non-http(s) LinkedIn URL is refused');
select throws_ok($$select public.update_my_profile('{"country":"australia"}')$$, '22023', null,
  'country must be an ISO alpha-2 code');
select throws_ok($$select public.save_onboarding_draft('{"phone":"1"}')$$, '42501', null,
  'an active employee cannot save an onboarding draft');
select tests.clear_authentication();
select is((select phone from public.employees where id = :'a'::uuid), '+61 400 000 000', 'A''s phone is updated');
select is((select compensation_amount from public.employees where id = :'a'::uuid), null::numeric,
  'A''s compensation is untouched');

select tests.authenticate_as(:'s'::uuid);
select throws_ok($$select public.update_my_profile('{"phone":"1"}')$$, '42501', null,
  'a suspended employee cannot update their profile');
select tests.clear_authentication();

-- ---------------------------------------------------------------------------
-- Onboarding
-- ---------------------------------------------------------------------------
update public.employees set onboarding_correction_note = 'Please fix your address' where id = :'o'::uuid;
select tests.authenticate_as(:'o'::uuid);
select lives_ok(
  $$select public.save_onboarding_draft('{"phone":"+61 400 111 222","address_line1":"1 Main St","city":"Melbourne","country":"AU","date_of_birth":"1990-05-01"}')$$,
  'an onboarding employee saves a complete draft');
select throws_ok($$select public.submit_onboarding()$$, '23502', null, 'submitting without a resume is refused');
select tests.clear_authentication();

insert into public.employee_documents (id, employee_id, type, title, visible_to_employee, created_by)
values ('00000000-0000-4000-a000-00000000d0c1', :'o', 'resume', 'Resume', true, :'o');
insert into public.employee_document_versions (id, document_id, version_no, storage_path, mime_type, size_bytes, uploaded_by)
values ('00000000-0000-4000-a000-0000000000c1', '00000000-0000-4000-a000-00000000d0c1', 1, 'o/resume/v1.pdf', 'application/pdf', 500, :'o');
update public.employee_documents set current_version_id = '00000000-0000-4000-a000-0000000000c1'
 where id = '00000000-0000-4000-a000-00000000d0c1';

select tests.authenticate_as(:'o'::uuid);
select lives_ok($$select public.submit_onboarding()$$, 'submitting with a resume and the required fields succeeds');
select throws_ok($$select public.submit_onboarding()$$, '42501', null, 'onboarding cannot be submitted twice');
select throws_ok($$select public.save_onboarding_draft('{}')$$, '42501', null, 'the draft is locked after submission');
select tests.clear_authentication();
select results_eq(
  $$select phone, city, country, date_of_birth, onboarding_submitted_at is not null, onboarding_correction_note
      from public.employees where employee_code = 'TST104'$$,
  $$values ('+61 400 111 222'::text, 'Melbourne'::text, 'AU'::text, '1990-05-01'::date, true, null::text)$$,
  'submit applies the draft, stamps the time and clears the correction note');

select * from finish();
rollback;

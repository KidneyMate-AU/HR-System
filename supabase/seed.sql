-- LOCAL DEV ONLY. Test accounts; never run against production.
-- Credentials are listed in the README "Local test accounts" table.

do $$
declare
  v_admin uuid := '11111111-1111-1111-1111-111111111111';
  v_john  uuid := '22222222-2222-2222-2222-222222222222';
  v_jane  uuid := '33333333-3333-3333-3333-333333333333';
  r record;
begin
  for r in
    select * from (values
      (v_admin, 'admin@kidneymate.test',      'DevAdminPassword!1'),
      (v_john,  'john.smith@kidneymate.test', 'DevEmployeePassword!1'),
      (v_jane,  'jane.doe@kidneymate.test',   'DevEmployeePassword!1')
    ) as t(id, email, pw)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change
    ) values (
      '00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated',
      r.email, extensions.crypt(r.pw, extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', '{}', now(), now(),
      '', '', '', ''
    );
    insert into auth.identities (
      id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), r.id, r.id::text, 'email',
      jsonb_build_object('sub', r.id::text, 'email', r.email, 'email_verified', true),
      now(), now(), now()
    );
  end loop;

  insert into public.app_users (id, role, username, full_name, status) values
    (v_admin, 'admin',    'KidneyMateAdmin', 'KidneyMate Admin', 'active'),
    (v_john,  'employee', 'JohnSmith',       'John Smith',       'active'),
    (v_jane,  'employee', 'JaneDoe',         'Jane Doe',         'suspended');

  insert into public.employees (id, employee_code, job_title, department_id, start_date) values
    (v_john, 'EMP001', 'Software Engineer', (select id from public.departments where name = 'Development'), '2026-01-05'),
    (v_jane, 'EMP002', 'UX Designer',       (select id from public.departments where name = 'UX Design'),   '2026-02-02');

  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, secret, created_at, updated_at)
  values (gen_random_uuid(), v_admin, 'Dev authenticator', 'totp', 'verified',
          'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', now(), now());
end $$;

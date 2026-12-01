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

-- Phase 5: one placeholder template per contractor agreement type (not legal advice).
insert into public.offer_letter_templates (name, body_md, agreement_type, is_default) values
  ('Independent contractor agreement', $b$> Template — review with your adviser before use.

# Independent Contractor Agreement

{{offer_date}}

Between **{{entity_legal_name}}** ({{trading_name}}) {{abn}} {{acn}}, {{registered_address}} ("the Company"), and **{{contractor_name}}** ({{business_name}}), tax residency {{tax_residency}} ("the Contractor"). Agreement reference: {{agreement_reference}}.

## Services

The Contractor will provide the following services as {{service_title}}:

{{service_scope}}

## Fees

- Fee method: {{fee_method}}
- Monthly fee: {{monthly_fee}}
- Hourly rate: {{hourly_rate}}
- Currency: {{fee_currency}}
- Target hours: {{weekly_target_hours}} per week, {{monthly_target_hours}} per month
- Payment terms: {{payment_terms_days}} days
- Additional hours: {{additional_hours_policy}}

## Term

This agreement ends on {{expiry_date}} unless ended earlier in writing.

## Independent contractor

The Contractor is an independent contractor and not an employee of the Company. The Contractor is responsible for their own tax and insurance arrangements.

Signed for the Company:

{{signatory_name}}
{{signatory_title}}
{{company_name}}$b$, 'independent_contractor_agreement', true),
  ('Statement of work', $b$> Template — review with your adviser before use.

# Statement of Work

{{offer_date}}

Between **{{entity_legal_name}}** ({{trading_name}}) {{abn}} {{acn}}, {{registered_address}} ("the Company"), and **{{contractor_name}}** ({{business_name}}), tax residency {{tax_residency}} ("the Contractor"). Agreement reference: {{agreement_reference}}.

## Services

The Contractor will provide the following services as {{service_title}}:

{{service_scope}}

## Deliverables and timing

[Describe the deliverables, milestones and acceptance criteria.]

## Fees

- Fee method: {{fee_method}}
- Monthly fee: {{monthly_fee}}
- Hourly rate: {{hourly_rate}}
- Currency: {{fee_currency}}
- Target hours: {{weekly_target_hours}} per week, {{monthly_target_hours}} per month
- Payment terms: {{payment_terms_days}} days
- Additional hours: {{additional_hours_policy}}

Signed for the Company:

{{signatory_name}}
{{signatory_title}}
{{company_name}}$b$, 'statement_of_work', true),
  ('IP assignment', $b$> Template — review with your adviser before use.

# Intellectual Property Assignment

{{offer_date}}

Between **{{entity_legal_name}}** ({{trading_name}}) {{abn}} {{acn}}, {{registered_address}} ("the Company"), and **{{contractor_name}}** ({{business_name}}), tax residency {{tax_residency}} ("the Contractor"). Agreement reference: {{agreement_reference}}.

## Intellectual property

Work product created by the Contractor in providing the services is assigned to the Company as described in this section. [Add the assignment and moral rights wording agreed with your adviser.]

Signed for the Company:

{{signatory_name}}
{{signatory_title}}
{{company_name}}$b$, 'ip_assignment', true),
  ('NDA', $b$> Template — review with your adviser before use.

# Non-Disclosure Agreement

{{offer_date}}

Between **{{entity_legal_name}}** ({{trading_name}}) {{abn}} {{acn}}, {{registered_address}} ("the Company"), and **{{contractor_name}}** ({{business_name}}), tax residency {{tax_residency}} ("the Contractor"). Agreement reference: {{agreement_reference}}.

## Confidentiality

The Contractor keeps the Company's confidential information, including patient and health information, confidential during and after the agreement. [Add the definition, exceptions and duration agreed with your adviser.]

Signed for the Company:

{{signatory_name}}
{{signatory_title}}
{{company_name}}$b$, 'nda', true),
  ('Information security agreement', $b$> Template — review with your adviser before use.

# Information Security Agreement

{{offer_date}}

Between **{{entity_legal_name}}** ({{trading_name}}) {{abn}} {{acn}}, {{registered_address}} ("the Company"), and **{{contractor_name}}** ({{business_name}}), tax residency {{tax_residency}} ("the Contractor"). Agreement reference: {{agreement_reference}}.

## Information security

The Contractor protects Company systems and data, uses approved tools only and reports incidents promptly. [Add the controls agreed with your adviser.]

Signed for the Company:

{{signatory_name}}
{{signatory_title}}
{{company_name}}$b$, 'information_security_agreement', true),
  ('Contractor information declaration', $b$> Template — review with your adviser before use.

# Contractor Information Declaration

{{offer_date}}

Between **{{entity_legal_name}}** ({{trading_name}}) {{abn}} {{acn}}, {{registered_address}} ("the Company"), and **{{contractor_name}}** ({{business_name}}), tax residency {{tax_residency}} ("the Contractor"). Agreement reference: {{agreement_reference}}.

## Declaration

The Contractor confirms the following details are correct.

- Legal name: {{contractor_name}}
- Business name: {{business_name}}
- Tax residency: {{tax_residency}}
- Service title: {{service_title}}

Signed for the Company:

{{signatory_name}}
{{signatory_title}}
{{company_name}}$b$, 'contractor_information_declaration', true),
  ('Agreement variation', $b$> Template — review with your adviser before use.

# Agreement Variation

{{offer_date}}

Between **{{entity_legal_name}}** ({{trading_name}}) {{abn}} {{acn}}, {{registered_address}} ("the Company"), and **{{contractor_name}}** ({{business_name}}), tax residency {{tax_residency}} ("the Contractor"). Agreement reference: {{agreement_reference}}.

## Variation

The agreement referenced above is varied as follows. All other terms stay the same.

[Describe the change.]

## Fees

- Fee method: {{fee_method}}
- Monthly fee: {{monthly_fee}}
- Hourly rate: {{hourly_rate}}
- Currency: {{fee_currency}}
- Target hours: {{weekly_target_hours}} per week, {{monthly_target_hours}} per month
- Payment terms: {{payment_terms_days}} days
- Additional hours: {{additional_hours_policy}}

Signed for the Company:

{{signatory_name}}
{{signatory_title}}
{{company_name}}$b$, 'agreement_variation', true),
  ('Termination notice', $b$> Template — review with your adviser before use.

# Termination Notice

{{offer_date}}

Between **{{entity_legal_name}}** ({{trading_name}}) {{abn}} {{acn}}, {{registered_address}} ("the Company"), and **{{contractor_name}}** ({{business_name}}), tax residency {{tax_residency}} ("the Contractor"). Agreement reference: {{agreement_reference}}.

## Notice

The agreement referenced above ends on [date]. [Add notice period, final payment and handover terms agreed with your adviser.]

Signed for the Company:

{{signatory_name}}
{{signatory_title}}
{{company_name}}$b$, 'termination_notice', true),
  ('Comprehensive service agreement', $b$> Template — review with your adviser before use.

# Comprehensive Service Agreement

{{offer_date}}

Between **{{entity_legal_name}}** ({{trading_name}}) {{abn}} {{acn}}, {{registered_address}} ("the Company"), and **{{contractor_name}}** ({{business_name}}), tax residency {{tax_residency}} ("the Contractor"). Agreement reference: {{agreement_reference}}.

## Services

The Contractor will provide the following services as {{service_title}}:

{{service_scope}}

## Fees

- Fee method: {{fee_method}}
- Monthly fee: {{monthly_fee}}
- Hourly rate: {{hourly_rate}}
- Currency: {{fee_currency}}
- Target hours: {{weekly_target_hours}} per week, {{monthly_target_hours}} per month
- Payment terms: {{payment_terms_days}} days
- Additional hours: {{additional_hours_policy}}

## Term

This agreement ends on {{expiry_date}} unless ended earlier in writing.

## Intellectual property

Work product created by the Contractor in providing the services is assigned to the Company as described in this section. [Add the assignment and moral rights wording agreed with your adviser.]

## Confidentiality

The Contractor keeps the Company's confidential information, including patient and health information, confidential during and after the agreement. [Add the definition, exceptions and duration agreed with your adviser.]

## Information security

The Contractor protects Company systems and data, uses approved tools only and reports incidents promptly. [Add the controls agreed with your adviser.]

Signed for the Company:

{{signatory_name}}
{{signatory_title}}
{{company_name}}$b$, 'comprehensive_service_agreement', true)
on conflict (name) do nothing;

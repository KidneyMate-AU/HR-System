-- Phase 5 Task 4 fix: a dedicated email for issued agreements (offers keep theirs).
alter table public.email_templates drop constraint email_templates_key_check;
alter table public.email_templates add constraint email_templates_key_check
  check (key in ('account_activation', 'password_reset', 'offer_letter_issued', 'agreement_issued'));

insert into public.email_templates (key, subject, body_md) values
  ('agreement_issued',
   'Your agreement from {{org_name}}',
   E'Hi {{employee_name}},\n\nYour agreement "{{title}}" is attached and ready to review in the staff portal:\n\n{{agreement_link}}')
on conflict (key) do nothing;

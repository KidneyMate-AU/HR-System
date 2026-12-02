-- Show the username in the activation email; only rewrites the row while it still holds the original default.
update public.email_templates
   set body_md = E'Hi {{employee_name}},\n\nYour {{org_name}} staff account is ready. Your username is: {{username}}\n\nActivate it within {{expires_in}}. You''ll confirm your username and choose a password:\n\n{{activation_link}}\n\nIf you weren''t expecting this, you can ignore this email.'
 where key = 'account_activation'
   and body_md = E'Hi {{employee_name}},\n\nYour {{org_name}} staff account is ready. Activate it within {{expires_in}}:\n\n{{activation_link}}\n\nIf you weren''t expecting this, you can ignore this email.';

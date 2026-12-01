-- Phase 5 Task 5: compliance checklist, organisation assessments, IP contribution register, access register.
-- Tracking only: nothing here determines legal compliance.

create type public.compliance_status as enum ('pending', 'completed', 'requires_review', 'not_applicable', 'expired');
create type public.compliance_item as enum (
  'classification_assessment', 'identity', 'tax_residency', 'signed_agreement', 'ip_assignment', 'confidentiality',
  'information_security', 'statement_of_work', 'payment_details_verified', 'access_permissions', 'offboarding');
create type public.org_assessment_topic as enum (
  'contractor_classification', 'au_employment_obligations', 'bd_employment_obligations', 'payg_withholding',
  'superannuation', 'gst', 'tpar', 'overseas_taxation', 'international_payments', 'cross_border_privacy');
create type public.access_system as enum (
  'github', 'figma', 'discord', 'google_drive', 'dev_infrastructure', 'staging_infrastructure', 'other');

create table public.compliance_items (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  item public.compliance_item not null,
  status public.compliance_status not null default 'pending',
  notes text check (notes is null or length(notes) <= 2000),
  evidence_document_version_id uuid references public.employee_document_versions (id),
  confirmed_by uuid references public.app_users (id),
  reviewed_at timestamptz,
  expires_on date,
  updated_at timestamptz not null default now(),
  unique (employee_id, item),
  constraint compliance_completed_needs_proof
    check (status <> 'completed' or evidence_document_version_id is not null or confirmed_by is not null)
);

create table public.org_compliance_assessments (
  topic public.org_assessment_topic primary key,
  status public.compliance_status not null default 'pending',
  notes text check (notes is null or length(notes) <= 4000),
  evidence_document_version_id uuid references public.employee_document_versions (id),
  reviewed_by uuid references public.app_users (id),
  reviewed_at timestamptz
);

create function public.all_https_urls(p_urls text[]) returns boolean
language sql immutable set search_path = ''
as $$ select coalesce(bool_and(u ~ '^https://[^[:space:]]+$'), true) from unnest(p_urls) u $$;

create table public.ip_contributions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  contributed_on date not null,
  project text not null check (length(btrim(project)) between 1 and 200),
  component text not null check (length(btrim(component)) between 1 and 200),
  description text not null check (length(description) between 5 and 2000),
  "references" text[] not null default '{}' check (cardinality("references") <= 10 and public.all_https_urls("references")),
  pre_existing_ip text check (pre_existing_ip is null or length(pre_existing_ip) <= 2000),
  third_party_materials text check (third_party_materials is null or length(third_party_materials) <= 2000),
  task_id uuid references public.tasks (id),
  work_update_id uuid references public.work_updates (id),
  agreement_id uuid references public.offer_letters (id),
  reviewed_by uuid references public.app_users (id),
  reviewed_at timestamptz,
  review_note text check (review_note is null or length(review_note) <= 2000),
  created_by uuid references public.app_users (id),
  created_at timestamptz not null default now()
);
create index ip_contributions_employee on public.ip_contributions (employee_id, contributed_on desc);

create table public.access_grants (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  system public.access_system not null,
  system_label text check (system_label is null or length(system_label) <= 120),
  permission_level text check (permission_level is null or length(permission_level) <= 120),
  production_patient_data boolean not null default false,
  justification text check (justification is null or length(justification) <= 2000),
  granted_by uuid references public.app_users (id),
  granted_on date not null default current_date,
  revoked_by uuid references public.app_users (id),
  revoked_on date,
  notes text check (notes is null or length(notes) <= 2000),
  constraint access_patient_data_needs_justification
    check (not production_patient_data or length(btrim(coalesce(justification, ''))) >= 20),
  check (revoked_on is null or revoked_on >= granted_on)
);
create index access_grants_employee on public.access_grants (employee_id, granted_on desc);

create trigger set_updated_at before update on public.compliance_items
  for each row execute function public.set_updated_at();
create trigger audit_compliance_items after insert or update or delete on public.compliance_items
  for each row execute function public.audit_row_change();
create trigger audit_org_compliance_assessments after insert or update or delete on public.org_compliance_assessments
  for each row execute function public.audit_row_change('topic');
create trigger audit_ip_contributions after insert or update or delete on public.ip_contributions
  for each row execute function public.audit_row_change();
create trigger audit_access_grants after insert or update or delete on public.access_grants
  for each row execute function public.audit_row_change();

alter table public.compliance_items enable row level security;
alter table public.org_compliance_assessments enable row level security;
alter table public.ip_contributions enable row level security;
alter table public.access_grants enable row level security;
revoke all on public.compliance_items, public.org_compliance_assessments, public.ip_contributions, public.access_grants
  from public, anon, authenticated;
grant all on public.compliance_items, public.org_compliance_assessments, public.ip_contributions, public.access_grants to service_role;
grant select, insert, update, delete on public.compliance_items, public.org_compliance_assessments, public.access_grants to authenticated;
grant select, insert, update, delete on public.ip_contributions to authenticated;

create policy compliance_items_select on public.compliance_items for select to authenticated
  using (public.is_admin() or (employee_id = auth.uid() and public.is_active_user()));
create policy compliance_items_admin on public.compliance_items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy org_assessments_admin on public.org_compliance_assessments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy access_grants_select on public.access_grants for select to authenticated
  using (public.is_admin() or (employee_id = auth.uid() and public.is_active_user()));
create policy access_grants_admin on public.access_grants for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy ip_select on public.ip_contributions for select to authenticated
  using (public.is_admin() or (employee_id = auth.uid() and public.is_active_user()));
create policy ip_admin on public.ip_contributions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy ip_own_insert on public.ip_contributions for insert to authenticated
  with check (employee_id = auth.uid() and public.is_active_user() and created_by = auth.uid()
              and reviewed_by is null and reviewed_at is null and review_note is null);
create policy ip_own_update on public.ip_contributions for update to authenticated
  using (employee_id = auth.uid() and public.is_active_user() and reviewed_at is null)
  with check (employee_id = auth.uid() and reviewed_by is null and reviewed_at is null and review_note is null);

-- The contractor answers an "Ask contractor" request by attaching a file of theirs.
create function public.submit_compliance_evidence(p_item public.compliance_item, p_version uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.employee_document_versions v
                   join public.employee_documents d on d.id = v.document_id
                  where v.id = p_version and d.employee_id = auth.uid() and d.type = 'compliance_evidence') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.compliance_items set evidence_document_version_id = p_version
   where employee_id = auth.uid() and item = p_item and status = 'requires_review';
  if not found then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.submit_compliance_evidence(public.compliance_item, uuid) from public, anon;
grant execute on function public.submit_compliance_evidence(public.compliance_item, uuid) to authenticated;

-- Nightly sweep (service role only): completed items past their expiry date become expired.
create function public.expire_compliance_items() returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_n int;
begin
  update public.compliance_items set status = 'expired'
   where status = 'completed' and expires_on is not null
     and expires_on < (now() at time zone coalesce((select reporting_tz from public.org_settings limit 1), 'UTC'))::date;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public.expire_compliance_items() from public, anon, authenticated;
grant execute on function public.expire_compliance_items() to service_role;

grant execute on function public.all_https_urls(text[]) to authenticated, service_role;

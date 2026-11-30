-- Phase 3: engagement type (employee or contractor). Existing rows default to employee.
create type public.engagement_type as enum ('employee', 'contractor');

alter table public.employees
  add column engagement_type public.engagement_type not null default 'employee';

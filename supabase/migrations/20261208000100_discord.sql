-- Discord: channel webhooks (sealed, service role only), notification -> outbox trigger,
-- and the daily work-update reminder.

-- Same as 20261206000100, plus: discord_channels never logs its ciphertext.
CREATE OR REPLACE FUNCTION public.audit_row_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id_col text := coalesce(tg_argv[0], 'id');
  v_strip text[] := case tg_table_name when 'employees' then array['onboarding_draft']
                                       when 'integration_credentials' then array['ciphertext']
                                       when 'bank_details' then array['ciphertext']
                                       when 'bank_detail_changes' then array['ciphertext']
                                       when 'discord_channels' then array['ciphertext']
                                       else array[]::text[] end;
  v_old jsonb;
  v_new jsonb;
  v_changes jsonb;
  v_id text;
  v_row jsonb;
  v_actor uuid;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_actor := coalesce(
    auth.uid(),
    nullif(case when tg_op = 'INSERT'
                then coalesce(v_row ->> 'updated_by', v_row ->> 'created_by', v_row ->> 'uploaded_by', v_row ->> 'issued_by')
                else v_row ->> 'updated_by' end, '')::uuid);

  if tg_op = 'INSERT' then
    v_new := to_jsonb(new) - v_strip;
    v_changes := jsonb_build_object('old', null, 'new', v_new);
    v_id := coalesce(v_new ->> v_id_col, v_new ->> 'key');
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old) - v_strip;
    v_changes := jsonb_build_object('old', v_old, 'new', null);
    v_id := coalesce(v_old ->> v_id_col, v_old ->> 'key');
  else
    v_old := to_jsonb(old) - v_strip;
    v_new := to_jsonb(new) - v_strip;
    v_id := coalesce(v_new ->> v_id_col, v_new ->> 'key');
    select coalesce(jsonb_object_agg(n.key, n.value), '{}'),
           coalesce(jsonb_object_agg(n.key, v_old -> n.key), '{}')
      into v_new, v_old
      from jsonb_each(to_jsonb(new) - v_strip) n
     where n.key <> 'updated_at' and n.value is distinct from (v_old -> n.key);
    if tg_table_name = 'employees' and v_new = '{}'::jsonb then
      return null;
    end if;
    v_changes := jsonb_build_object('old', v_old, 'new', v_new);
  end if;

  insert into public.audit_log (actor_id, action, entity_type, entity_id, changes)
  values (v_actor, tg_op, tg_table_name, v_id, v_changes);
  return null;
end;
$function$;

alter table public.outbound_messages drop constraint outbound_messages_channel_check;
alter table public.outbound_messages add constraint outbound_messages_channel_check check (channel in ('email', 'discord'));

create table public.discord_channels (
  purpose text primary key check (purpose in ('tasks', 'availability', 'attendance', 'work_updates')),
  ciphertext text not null,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.discord_channels enable row level security;
revoke all on public.discord_channels from public, anon, authenticated;
grant all on public.discord_channels to service_role;
create trigger audit_row_change after insert or update or delete on public.discord_channels
  for each row execute function public.audit_row_change('purpose');

-- Every notification reaches Discord through here, whoever raised it. The message itself is built
-- at send time from the kind alone; only the kind and the in-app path are stored.
create function public.notifications_to_discord()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_purpose text := case new.kind
    when 'task_assigned' then 'tasks' when 'task_due' then 'tasks' when 'task_overdue' then 'tasks'
    when 'availability_request' then 'availability'
    when 'missing_clock_off' then 'attendance' when 'attendance_rejected' then 'attendance'
    when 'attendance_correction_requested' then 'attendance'
    when 'work_update_reminder' then 'work_updates' when 'work_update_changes' then 'work_updates'
  end;
begin
  if v_purpose is null or not exists (select 1 from public.discord_channels where purpose = v_purpose) then
    return null;
  end if;
  insert into public.outbound_messages (channel, to_user, template_key, payload, dedupe_key)
  values ('discord', new.user_id, v_purpose, jsonb_build_object('kind', new.kind, 'link', new.link), 'discord:' || new.id)
  on conflict (dedupe_key) do nothing;
  return null;
end;
$$;
revoke execute on function public.notifications_to_discord() from public, anon, authenticated, service_role;
create trigger notifications_to_discord after insert on public.notifications
  for each row execute function public.notifications_to_discord();

-- Outstanding work updates: people with a shift today (reporting zone) and nothing submitted or reviewed.
create function public.work_update_reminders()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date;
  v_n int;
begin
  select (now() at time zone reporting_tz)::date into v_today from public.org_settings;
  v_today := coalesce(v_today, current_date);
  with targets as (
    select distinct s.employee_id
      from public.shifts s
      join public.app_users u on u.id = s.employee_id and u.status = 'active'
     where s.work_date = v_today
       and not exists (select 1 from public.work_updates w
                        where w.employee_id = s.employee_id and w.work_date = v_today
                          and w.status in ('submitted', 'reviewed'))
  ), ins as (
    insert into public.notifications (user_id, kind, title, link, dedupe_key)
    select employee_id, 'work_update_reminder', 'Work update reminder', '/work-updates',
           'work-update-reminder:' || employee_id || ':' || v_today
      from targets
    on conflict (user_id, dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_n from ins;
  return v_n;
end;
$$;
revoke execute on function public.work_update_reminders() from public, anon, authenticated;
grant execute on function public.work_update_reminders() to service_role;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('work-update-reminders', '0 12 * * *', 'select public.work_update_reminders()');
exception when others then
  raise notice 'pg_cron unavailable (%); work_update_reminders() must be scheduled elsewhere', sqlerrm;
end;
$$;

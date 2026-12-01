-- Task 1 review fixes: decide_bank_change guards.
create or replace function public.decide_bank_change(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.bank_detail_changes;
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  if p_approve is null then
    raise exception 'Approve or reject.' using errcode = '22004';
  end if;
  select * into v_row from public.bank_detail_changes where id = p_id for update;
  if not found then
    raise exception 'Change not found.' using errcode = 'P0002';
  end if;
  if v_row.requested_by is not distinct from auth.uid() then
    raise exception 'You cannot decide your own request.' using errcode = '42501';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'This change was already decided.' using errcode = '55000';
  end if;
  if p_approve and not exists (
    select 1 from public.employees e join public.app_users u on u.id = e.id
     where e.id = v_row.employee_id and e.engagement_type = 'contractor' and u.status = 'active'
  ) then
    raise exception 'The person is no longer an active contractor.' using errcode = '55000';
  end if;
  update public.bank_detail_changes
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = p_id;
  if p_approve then
    insert into public.bank_details (employee_id, ciphertext, last4, approved_by, approved_at)
    values (v_row.employee_id, v_row.ciphertext, v_row.last4, auth.uid(), now())
    on conflict (employee_id) do update
      set ciphertext = excluded.ciphertext, last4 = excluded.last4,
          approved_by = excluded.approved_by, approved_at = excluded.approved_at;
  end if;
end;
$$;

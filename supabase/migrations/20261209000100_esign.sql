-- Sign to accept: the employee types their legal name and draws a signature; the acceptance and the
-- signature are recorded together. The signed PDF is generated afterwards by the server.

-- Same as 20261208000100, plus: offer_signatures never logs the drawn signature.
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
                                       when 'offer_signatures' then array['signature_png']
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

create table public.offer_signatures (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.offer_letters (id),
  version_id uuid not null unique references public.offer_letter_versions (id),
  signer_id uuid not null references public.app_users (id),
  typed_name text not null check (length(typed_name) between 2 and 120),
  -- base64 PNG, no data-URL prefix
  signature_png text not null check (length(signature_png) between 1 and 200000),
  signed_at timestamptz not null default now(),
  ip text check (ip is null or length(ip) <= 64),
  user_agent text check (user_agent is null or length(user_agent) <= 400),
  original_checksum text,
  signed_document_version_id uuid references public.employee_document_versions (id)
);
create index offer_signatures_offer_idx on public.offer_signatures (offer_id);
alter table public.offer_signatures enable row level security;
revoke all on public.offer_signatures from public, anon, authenticated;
grant select on public.offer_signatures to authenticated;
grant select on public.offer_signatures to service_role;
create policy offer_signatures_select on public.offer_signatures for select to authenticated
  using (public.is_admin() or (signer_id = auth.uid() and public.is_active_user()));
create trigger audit_row_change after insert or update or delete on public.offer_signatures
  for each row execute function public.audit_row_change('offer_id');

create function public.sign_offer(
  p_offer uuid, p_version uuid, p_typed_name text, p_signature_png text, p_ip text, p_user_agent text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_offer public.offer_letters%rowtype;
  v_legal text;
  v_checksum text;
  v_id uuid;
  v_bytes bytea;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'account is not active' using errcode = '42501';
  end if;
  if p_offer is null or p_version is null then
    raise exception 'offer and version are required' using errcode = '22023';
  end if;

  select * into v_offer from public.offer_letters where id = p_offer for update;
  if not found or v_offer.employee_id <> auth.uid() then
    raise exception 'offer not found' using errcode = '42501';
  end if;

  -- Signing twice for the same version is a no-op.
  select id into v_id from public.offer_signatures where version_id = p_version and offer_id = p_offer and signer_id = auth.uid();
  if v_id is not null then
    return v_id;
  end if;

  if v_offer.status <> 'issued' then
    raise exception 'offer is not awaiting a response' using errcode = 'P0001';
  end if;
  if v_offer.current_version_id is distinct from p_version then
    raise exception 'This offer has been updated. Please review the latest version.' using errcode = 'P0001';
  end if;

  select coalesce(nullif(btrim(e.legal_name), ''), u.full_name) into v_legal
    from public.app_users u left join public.employees e on e.id = u.id
   where u.id = auth.uid();
  if p_typed_name is null or lower(btrim(p_typed_name)) is distinct from lower(btrim(v_legal)) then
    raise exception 'Type your full legal name exactly as shown' using errcode = '22023';
  end if;

  if p_signature_png is null or length(p_signature_png) > 200000 or p_signature_png !~ '^[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'The signature is not valid' using errcode = '22023';
  end if;
  begin
    v_bytes := decode(p_signature_png, 'base64');
  exception when others then
    raise exception 'The signature is not valid' using errcode = '22023';
  end;
  if length(v_bytes) < 200 or substring(v_bytes from 1 for 8) <> '\x89504e470d0a1a0a'::bytea then
    raise exception 'The signature is not valid' using errcode = '22023';
  end if;

  select checksum into v_checksum from public.offer_letter_versions where id = p_version;

  insert into public.offer_signatures (offer_id, version_id, signer_id, typed_name, signature_png, ip, user_agent, original_checksum)
  values (p_offer, p_version, auth.uid(), btrim(p_typed_name), p_signature_png, left(p_ip, 64), left(p_user_agent, 400), v_checksum)
  returning id into v_id;

  perform public.respond_to_offer(p_offer, p_version, true);
  return v_id;
end;
$$;
revoke execute on function public.sign_offer(uuid, uuid, text, text, text, text) from public, anon, service_role;
grant execute on function public.sign_offer(uuid, uuid, text, text, text, text) to authenticated;

-- The server links the generated signed PDF once it exists (service role only).
create function public.link_signed_document(p_signature uuid, p_version uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_sig public.offer_signatures%rowtype;
  v_offer public.offer_letters%rowtype;
  v_doc uuid;
begin
  select * into v_sig from public.offer_signatures where id = p_signature;
  if not found then
    raise exception 'signature not found' using errcode = 'P0002';
  end if;
  select * into v_offer from public.offer_letters where id = v_sig.offer_id for update;
  select d.id into v_doc
    from public.employee_document_versions v
    join public.employee_documents d on d.id = v.document_id
   where v.id = p_version and d.employee_id = v_offer.employee_id and d.type = 'signed_agreement';
  if v_doc is null then
    raise exception 'That file is not a signed copy for this agreement.' using errcode = '22023';
  end if;
  perform set_config('app.offer_signed_copy', v_offer.id::text, true);
  update public.offer_letters set signed_document_version_id = p_version where id = v_offer.id;
  perform set_config('app.offer_signed_copy', '', true);
  update public.offer_signatures set signed_document_version_id = p_version where id = p_signature;
  update public.employee_documents set visible_to_employee = true where id = v_doc;
end;
$$;
revoke execute on function public.link_signed_document(uuid, uuid) from public, anon, authenticated;
grant execute on function public.link_signed_document(uuid, uuid) to service_role;

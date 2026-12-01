-- Phase 5 final review fixes.

-- 1. Contractors read payments / register rows only through safe columns (admins use the service client).
revoke select on public.payments from authenticated;
grant select (id, invoice_id, confirmation_no, paid_on, method, amount_sent, currency, transaction_ref, verification, verified_at,
              contractor_ack_at, discrepancy_note, receipt_document_version_id, confirmation_document_version_id, recorded_at)
  on public.payments to authenticated;

revoke select on public.compliance_items, public.access_grants from authenticated;
grant select (id, employee_id, item, status, evidence_document_version_id, confirmed_by, reviewed_at, expires_on, updated_at)
  on public.compliance_items to authenticated;
grant select (id, employee_id, system, system_label, permission_level, production_patient_data, granted_by, granted_on, revoked_by, revoked_on)
  on public.access_grants to authenticated;

-- 7. The number pattern must make numbers unique per contractor and month.
alter table public.org_settings add constraint org_invoice_number_pattern_check
  check (invoice_number_pattern ~ '\{contractorCode\}' and invoice_number_pattern ~ '\{YYYY\}'
         and invoice_number_pattern ~ '\{MM\}' and invoice_number_pattern ~ '\{seq:[0-9]+\}');

-- 2. Only service agreements unlock invoicing.
create or replace function public.invoice_request_check(p_employee uuid, p_start date, p_end date)
returns uuid  -- the accepted agreement version
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org public.org_settings;
  v_opens date;
  v_agreement uuid;
begin
  if p_start is null or p_end is null or extract(day from p_start) <> 1
     or p_end <> (date_trunc('month', p_start::timestamp) + interval '1 month - 1 day')::date then
    raise exception 'The billing period must be one full calendar month.' using errcode = '55000';
  end if;
  select * into v_org from public.org_settings where id;
  v_opens := p_end - v_org.invoice_request_opens_days_before;
  if (now() at time zone v_org.reporting_tz)::date < v_opens then
    raise exception 'Payment requests for this month open on %.', to_char(v_opens, 'YYYY-MM-DD') using errcode = '55000';
  end if;
  if coalesce(cardinality(public.entity_issue_blockers()), 0) > 0 then
    raise exception 'Payment requests are unavailable until the company''s legal entity details are complete.' using errcode = '55000';
  end if;
  select o.responded_version_id into v_agreement
    from public.offer_letters o
   where o.employee_id = p_employee and o.status = 'accepted' and o.agreement_type in ('independent_contractor_agreement', 'statement_of_work', 'comprehensive_service_agreement')
   order by o.responded_at desc limit 1;
  if v_agreement is null then
    raise exception 'You need an accepted service agreement before requesting payment.' using errcode = '55000';
  end if;
  return v_agreement;
end;
$$;

-- 6. No zero-total invoices.
create or replace function public.submit_invoice(p_invoice uuid, p_statement_total numeric, p_external_number text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_s jsonb;
  v_org public.org_settings;
  v_today date;
  v_terms int;
  v_number text;
  v_ext text := nullif(btrim(p_external_number), '');
begin
  select * into v_inv from public.invoices where id = p_invoice for update;
  if not found or v_inv.employee_id is distinct from auth.uid() or not public.is_active_user() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if v_inv.status <> 'draft' then
    return v_inv.number;  -- a double submit returns the number already given
  end if;
  if v_ext is not null and length(v_ext) > 60 then
    raise exception 'Invoice numbers can be at most 60 characters.' using errcode = '22023';
  end if;

  if v_inv.total = 0 then
    raise exception 'This invoice totals 0.00, so there is nothing to request. Check your approved hours.' using errcode = '55000';
  end if;

  perform public.invoice_request_check(v_inv.employee_id, v_inv.period_start, v_inv.period_end);
  v_s := public.service_statement(v_inv.employee_id, v_inv.period_start, v_inv.period_end);
  if p_statement_total is null or (v_s ->> 'total')::numeric <> p_statement_total
     or (v_inv.statement_snapshot ->> 'total')::numeric <> p_statement_total
     or v_s -> 'lines' is distinct from v_inv.statement_snapshot -> 'lines' then
    raise exception 'Your hours changed — review the preview again.' using errcode = '40001';
  end if;

  select * into v_org from public.org_settings where id;
  v_today := (now() at time zone v_org.reporting_tz)::date;
  select (t ->> 'payment_terms_days')::int into v_terms
    from jsonb_array_elements(v_s -> 'terms') t order by t ->> 'effective_from' desc limit 1;
  v_terms := coalesce(v_terms, v_org.default_payment_terms_days);
  v_number := public.next_invoice_number(v_inv.employee_id, v_inv.period_end);

  perform set_config('app.invoice_transition', 'on', true);
  update public.invoices i
     set status = 'submitted', number = v_number, statement_snapshot = v_s,
         source = case when v_ext is null then 'generated'::public.invoice_source else 'external' end,
         external_number = v_ext, confirmed_at = now(), submitted_at = now(), due_date = v_today + v_terms,
         entity_snapshot = jsonb_build_object(
           'trading_name', v_org.org_name, 'legal_name', v_org.legal_name, 'abn', v_org.abn, 'acn', v_org.acn,
           'registered_address', v_org.company_address, 'registered_country', v_org.registered_country,
           'billing_email', v_org.billing_email),
         contractor_snapshot = (
           select jsonb_build_object(
             'employee_code', e.employee_code, 'full_name', u.full_name, 'legal_name', e.legal_name,
             'business_name', e.business_name, 'business_status', e.business_status,
             'address', array_remove(array[e.address_line1, e.address_line2,
                          nullif(concat_ws(' ', e.city, e.state_region, e.postcode), ''), e.country], null),
             'tax_residency', e.tax_residency, 'tax_identifiers', e.tax_identifiers,
             'service_title', e.service_title, 'agreement_reference', e.agreement_reference,
             'agreement', jsonb_build_object('title', coalesce(o.title, o.agreement_type::text), 'version_no', v.version_no,
                                             'checksum', v.checksum),
             'bank_last4', b.last4, 'issue_date', v_today, 'payment_terms_days', v_terms)
             from public.employees e
             join public.app_users u on u.id = e.id
             join public.offer_letter_versions v on v.id = i.agreement_version_id
             join public.offer_letters o on o.id = v.offer_id
             left join public.bank_details b on b.employee_id = e.id
            where e.id = i.employee_id)
   where i.id = p_invoice;
  perform set_config('app.invoice_transition', '', true);
  insert into public.invoice_events (invoice_id, from_status, to_status, actor_id)
  values (p_invoice, 'draft', 'submitted', auth.uid());
  return v_number;
end;
$$;

-- 8, 9. record_payment: key scoped to the invoice, no future dates, no silent rounding.
create or replace function public.record_payment(
  p_invoice uuid, p_paid_on date, p_method public.payment_method, p_amount_sent numeric, p_currency char(3),
  p_amount_received numeric default null, p_recipient_currency char(3) default null, p_aud_debited numeric default null,
  p_fx_rate numeric default null, p_fees numeric default null, p_fee_currency char(3) default null,
  p_transaction_ref text default null, p_notes text default null, p_idempotency uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_inv public.invoices;
  v_id uuid;
  v_out numeric;
  v_to public.invoice_status;
  v_n int;
  v_no text;
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  select * into v_inv from public.invoices where id = p_invoice for update;
  if not found or v_inv.status = 'draft' then
    raise exception 'Invoice not found.' using errcode = 'P0002';
  end if;
  -- A retry with the same key returns the first payment (checked under the lock, so races are safe too).
  if p_idempotency is not null then
    select id into v_id from public.payments where idempotency_key = p_idempotency and invoice_id = p_invoice;
    if found then return v_id; end if;
  end if;
  if v_inv.status not in ('approved_for_payment', 'partially_paid') then
    raise exception 'Payments can be recorded only for invoices approved for payment.' using errcode = '55000';
  end if;
  if p_currency is distinct from v_inv.currency then
    raise exception 'The payment currency must match the invoice currency (%).', v_inv.currency using errcode = '22023';
  end if;
  if p_paid_on is null or p_amount_sent is null or p_amount_sent <= 0 or p_amount_sent <> round(p_amount_sent, 2) then
    raise exception 'Enter a payment date and an amount above 0 with at most 2 decimals.' using errcode = '22023';
  end if;
  if p_paid_on > (now() at time zone (select reporting_tz from public.org_settings where id))::date then
    raise exception 'The payment date cannot be in the future.' using errcode = '22023';
  end if;
  if p_amount_received <> round(p_amount_received, 2) or p_aud_debited <> round(p_aud_debited, 2)
     or p_fees <> round(p_fees, 2) or p_fx_rate <> round(p_fx_rate, 8) then
    raise exception 'Amounts can have at most 2 decimals (exchange rate 8).' using errcode = '22023';
  end if;
  v_out := public.invoice_outstanding(p_invoice);
  if p_amount_sent > v_out then
    raise exception 'The payment exceeds the outstanding balance of %.', v_out using errcode = '22023';
  end if;
  v_n := (select count(*) from public.payments where invoice_id = p_invoice) + 1;
  v_no := 'PC-' || v_inv.number || '-' || v_n;
  insert into public.payments (invoice_id, confirmation_no, paid_on, method, amount_sent, currency, amount_received,
    recipient_currency, aud_debited, fx_rate, fees, fee_currency, transaction_ref, notes, recorded_by, idempotency_key)
  values (p_invoice, v_no, p_paid_on, p_method, p_amount_sent, p_currency, p_amount_received, p_recipient_currency,
    p_aud_debited, p_fx_rate, p_fees, p_fee_currency, nullif(btrim(p_transaction_ref), ''), nullif(btrim(p_notes), ''),
    auth.uid(), p_idempotency)
  returning id into v_id;

  v_to := case when v_out - p_amount_sent = 0 then 'paid' else 'partially_paid' end;
  perform set_config('app.invoice_transition', 'on', true);
  update public.invoices set status = v_to where id = p_invoice;
  perform set_config('app.invoice_transition', '', true);
  insert into public.invoice_events (invoice_id, from_status, to_status, note, actor_id)
  values (p_invoice, v_inv.status, v_to, 'Payment ' || v_no || ' recorded', auth.uid());
  return v_id;
end;
$$;

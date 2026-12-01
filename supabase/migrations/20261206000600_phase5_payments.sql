-- Phase 5 Task 7: payments against approved invoices, confirmations, verification and acknowledgement.

create type public.payment_verification as enum ('recorded', 'verified', 'acknowledged', 'disputed');

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id),
  confirmation_no text not null unique,
  paid_on date not null,
  method public.payment_method not null,
  amount_sent numeric(14,2) not null check (amount_sent > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  amount_received numeric(14,2) check (amount_received is null or amount_received > 0),
  recipient_currency char(3) check (recipient_currency is null or recipient_currency ~ '^[A-Z]{3}$'),
  aud_debited numeric(14,2) check (aud_debited is null or aud_debited > 0),
  fx_rate numeric(18,8) check (fx_rate is null or fx_rate > 0),
  fees numeric(14,2) check (fees is null or fees >= 0),
  fee_currency char(3) check (fee_currency is null or fee_currency ~ '^[A-Z]{3}$'),
  transaction_ref text check (transaction_ref is null or length(transaction_ref) <= 200),
  receipt_document_version_id uuid references public.employee_document_versions (id),
  notes text check (notes is null or length(notes) <= 1000),
  recorded_by uuid not null default auth.uid() references public.app_users (id),
  recorded_at timestamptz not null default now(),
  verification public.payment_verification not null default 'recorded',
  verified_by uuid references public.app_users (id),
  verified_at timestamptz,
  contractor_ack_at timestamptz,
  discrepancy_note text check (discrepancy_note is null or length(discrepancy_note) <= 1000),
  confirmation_document_version_id uuid references public.employee_document_versions (id),
  idempotency_key uuid unique,
  check (amount_received is null or recipient_currency is not null),
  check (fees is null or fee_currency is not null)
);
create index payments_invoice_idx on public.payments (invoice_id, recorded_at);
create index payments_paid_on_idx on public.payments (paid_on);

-- Money is immutable; only the verification fields and a one-time link to each document may change.
create function public.guard_payment_frozen()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_free constant text[] := array['verification', 'verified_by', 'verified_at', 'contractor_ack_at', 'discrepancy_note',
                                  'receipt_document_version_id', 'confirmation_document_version_id'];
begin
  if tg_op = 'DELETE' then
    raise exception 'A payment cannot be deleted.' using errcode = '55000';
  end if;
  if (to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free)
     or (old.receipt_document_version_id is not null and new.receipt_document_version_id is distinct from old.receipt_document_version_id)
     or (old.confirmation_document_version_id is not null
         and new.confirmation_document_version_id is distinct from old.confirmation_document_version_id) then
    raise exception 'A recorded payment cannot be changed.' using errcode = '55000';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_payment_frozen() from public, anon, authenticated, service_role;
create trigger guard_payment_frozen before update or delete on public.payments
  for each row execute function public.guard_payment_frozen();
create trigger audit_row_change after insert or update or delete on public.payments
  for each row execute function public.audit_row_change();

alter table public.payments enable row level security;
revoke all on public.payments from public, anon, authenticated, service_role;
grant select on public.payments to authenticated, service_role;
grant update (receipt_document_version_id, confirmation_document_version_id) on public.payments to service_role;
-- Whoever can see the invoice (its contractor while active, or an admin) can see its payments.
create policy payments_select on public.payments for select to authenticated
  using (exists (select 1 from public.invoices i where i.id = invoice_id));

-- Outstanding now subtracts what was sent. Invoker, so a contractor only ever sums their own payments.
create or replace function public.invoice_outstanding(p_invoice uuid)
returns numeric
language sql stable set search_path = ''
as $$
  select public.invoice_amount_due(p_invoice)
         - coalesce((select sum(p.amount_sent) from public.payments p where p.invoice_id = p_invoice), 0);
$$;

-- The balance right after one payment (used on its confirmation).
create function public.payment_outstanding_after(p_payment uuid)
returns numeric
language sql stable set search_path = ''
as $$
  select public.invoice_amount_due(p.invoice_id)
         - (select coalesce(sum(q.amount_sent), 0) from public.payments q
             where q.invoice_id = p.invoice_id and (q.recorded_at, q.id) <= (p.recorded_at, p.id))
    from public.payments p where p.id = p_payment;
$$;

create function public.record_payment(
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
    select id into v_id from public.payments where idempotency_key = p_idempotency;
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

create function public.verify_payment(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  update public.payments set verification = 'verified', verified_by = auth.uid(), verified_at = now()
   where id = p_id and verification = 'recorded';
  if not found then
    raise exception 'Only a recorded payment can be verified.' using errcode = '55000';
  end if;
end;
$$;

create function public.acknowledge_payment(p_id uuid, p_ok boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.payments;
begin
  select p.* into v_p from public.payments p join public.invoices i on i.id = p.invoice_id
   where p.id = p_id and i.employee_id = auth.uid() and public.is_active_user() for update of p;
  if not found then
    raise exception 'You can''t do that.' using errcode = '42501';
  end if;
  if v_p.verification not in ('recorded', 'verified') then
    raise exception 'This payment has already been answered.' using errcode = '55000';
  end if;
  if p_ok then
    update public.payments set verification = 'acknowledged', contractor_ack_at = now() where id = p_id;
  else
    if length(btrim(coalesce(p_note, ''))) not between 5 and 1000 then
      raise exception 'Describe the discrepancy (5–1000 characters).' using errcode = '22023';
    end if;
    update public.payments set verification = 'disputed', discrepancy_note = btrim(p_note) where id = p_id;
  end if;
end;
$$;

-- Overview: paid this month is the sum sent in the reporting month, per invoice currency.
create or replace function public.finance_overview()
returns table (currency char(3), pending_count int, pending_total text, approved_count int, approved_total text,
               overdue_count int, overdue_total text, outstanding_total text, paid_this_month text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone (select reporting_tz from public.org_settings where id))::date;
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  return query
    select i.currency,
           (count(*) filter (where i.status in ('submitted', 'under_review')))::int,
           coalesce(sum(i.total) filter (where i.status in ('submitted', 'under_review')), 0)::numeric(14,2)::text,
           (count(*) filter (where i.status = 'approved_for_payment'))::int,
           coalesce(sum(public.invoice_amount_due(i.id)) filter (where i.status = 'approved_for_payment'), 0)::numeric(14,2)::text,
           (count(*) filter (where i.due_date < v_today and i.status not in ('paid', 'cancelled')))::int,
           coalesce(sum(public.invoice_outstanding(i.id)) filter (where i.due_date < v_today and i.status not in ('paid', 'cancelled')), 0)::numeric(14,2)::text,
           coalesce(sum(public.invoice_outstanding(i.id)) filter (where i.status in ('approved_for_payment', 'partially_paid')), 0)::numeric(14,2)::text,
           coalesce((select sum(p.amount_sent) from public.payments p
                      where p.currency = i.currency and date_trunc('month', p.paid_on) = date_trunc('month', v_today)), 0)::numeric(14,2)::text
      from public.invoices i
     where i.status not in ('draft', 'cancelled')
     group by i.currency
     order by i.currency;
end;
$$;

revoke execute on function public.record_payment(uuid, date, public.payment_method, numeric, char, numeric, char, numeric, numeric, numeric, char, text, text, uuid),
  public.verify_payment(uuid), public.acknowledge_payment(uuid, boolean, text), public.payment_outstanding_after(uuid)
  from public, anon;
grant execute on function public.record_payment(uuid, date, public.payment_method, numeric, char, numeric, char, numeric, numeric, numeric, char, text, text, uuid),
  public.verify_payment(uuid), public.acknowledge_payment(uuid, boolean, text) to authenticated;
grant execute on function public.payment_outstanding_after(uuid) to authenticated, service_role;

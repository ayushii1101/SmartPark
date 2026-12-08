-- SmartPark Razorpay Phase 2 foundation: payment attempts and order attachment
-- (review only).
--
-- This migration builds on 0003_payment_foundation.sql and
-- 0004_payment_privilege_hardening.sql. It adds durable payment-attempt
-- tracking and an atomic, service-role-only RPC for attaching an existing
-- Razorpay order to a booking. It does not call Razorpay, add server routes,
-- add frontend checkout, process webhooks, schedule jobs, or apply refunds.
--
-- Assumptions / dependencies (verified from 0003/0004):
--   * public.bookings has payment columns and trusted payment-operation token
--     helpers: payment_operation_token() and is_trusted_payment_context().
--   * validate_booking() allows trusted payment-context updates to pass through
--     while protecting payment fields from normal authenticated/admin writes.
--   * confirm_booking_payment() requires current_user = 'service_role',
--     SECURITY INVOKER, booking PENDING/REQUIRES_PAYMENT, unexpired hold,
--     attached razorpay_order_id match, and exact amount.
--   * booking.razorpay_order_id and booking.razorpay_payment_id already have
--     partial unique indexes from 0003.
--
-- This file is for local review only. Do not apply it automatically.

-- ---------------------------------------------------------------------------
-- 1. Payment attempt status enum
-- ---------------------------------------------------------------------------

create type public.payment_attempt_status as enum (
  'CLAIMED',
  'CREATE_PENDING',
  'ORDER_CREATED',
  'ATTACHED',
  'FAILED_SAFE',
  'REQUIRES_RECONCILIATION',
  'SUPERSEDED'
);

-- ---------------------------------------------------------------------------
-- 2. Payment attempts table
-- ---------------------------------------------------------------------------
-- Audit retention requirement: booking_id and user_id use ON DELETE RESTRICT.
-- This prevents silent erasure of payment-attempt audit records if a booking
-- or profile deletion is attempted while attempts exist. RESTRICT is chosen
-- over NO ACTION for immediate enforcement and over SET NULL/CASCADE because
-- payment attempts must remain attributable and durable. The tradeoff is that
-- booking/profile deletion is blocked until audit-retention policy explicitly
-- handles related attempts.

create table public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  attempt_key text not null,
  receipt text not null,
  expected_amount_paise bigint not null check (expected_amount_paise > 0),
  currency text not null default 'INR' check (btrim(currency) <> ''),
  status public.payment_attempt_status not null,
  razorpay_order_id text,
  failure_code text,
  failure_reason text,
  claim_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  order_created_at timestamptz,
  attached_at timestamptz,
  reconciliation_requested_at timestamptz,
  reconciled_at timestamptz,

  constraint payment_attempts_attempt_key_present check (btrim(attempt_key) <> ''),
  constraint payment_attempts_receipt_present check (btrim(receipt) <> ''),
  constraint payment_attempts_razorpay_order_id_present check (
    razorpay_order_id is null or btrim(razorpay_order_id) <> ''
  ),
  constraint payment_attempts_failure_code_present check (
    failure_code is null or btrim(failure_code) <> ''
  ),
  constraint payment_attempts_failure_reason_present check (
    failure_reason is null or btrim(failure_reason) <> ''
  ),
  constraint payment_attempts_claim_lease_required check (
    status not in ('CLAIMED', 'CREATE_PENDING') or claim_expires_at is not null
  ),
  constraint payment_attempts_order_created_requires_order check (
    status not in ('ORDER_CREATED', 'ATTACHED') or razorpay_order_id is not null
  ),
  constraint payment_attempts_order_created_timestamp check (
    status <> 'ORDER_CREATED' or order_created_at is not null
  ),
  constraint payment_attempts_attached_timestamp check (
    status <> 'ATTACHED' or attached_at is not null
  ),
  constraint payment_attempts_reconciliation_requested_timestamp check (
    status <> 'REQUIRES_RECONCILIATION' or reconciliation_requested_at is not null
  ),
  constraint payment_attempts_reconciled_timestamp check (
    reconciled_at is null or reconciliation_requested_at is not null
  ),
  constraint payment_attempts_failed_safe_has_no_order check (
    status <> 'FAILED_SAFE' or razorpay_order_id is null
  ),
  constraint payment_attempts_attached_after_order_created check (
    attached_at is null or order_created_at is null or attached_at >= order_created_at
  )
);

comment on table public.payment_attempts is
  'Durable Razorpay payment-attempt ledger. Service-role only; no authenticated browser access.';

comment on column public.payment_attempts.attempt_key is
  'Server-generated idempotency key for one create-order attempt chain. Unique across attempts.';

comment on column public.payment_attempts.receipt is
  'Local unique receipt stored for audit/correlation. Do not assume Razorpay receipt idempotency.';

comment on column public.payment_attempts.claim_expires_at is
  'Lease/observability timestamp for CLAIMED/CREATE_PENDING attempts. A stale lease never proves Razorpay order creation failed.';

-- ---------------------------------------------------------------------------
-- 3. Indexes and concurrency constraints
-- ---------------------------------------------------------------------------

create unique index payment_attempts_attempt_key_key
  on public.payment_attempts (attempt_key);

create unique index payment_attempts_receipt_key
  on public.payment_attempts (receipt);

-- One non-null Razorpay order id may be owned by at most one attempt row.
create unique index payment_attempts_razorpay_order_id_key
  on public.payment_attempts (razorpay_order_id)
  where razorpay_order_id is not null;

-- Active/conflicting-attempt guard. A booking must not permit a new attempt
-- while an earlier attempt is CLAIMED, CREATE_PENDING, ORDER_CREATED, or
-- REQUIRES_RECONCILIATION. This partial unique index enforces the rule at the
-- database level; RPCs also lock the booking row and perform conflict checks so
-- concurrent requests serialize and return a safe conflict.
create unique index payment_attempts_active_booking_key
  on public.payment_attempts (booking_id)
  where status in ('CLAIMED', 'CREATE_PENDING', 'ORDER_CREATED', 'REQUIRES_RECONCILIATION');

create index payment_attempts_booking_created_at_idx
  on public.payment_attempts (booking_id, created_at desc);

create index payment_attempts_status_claim_expires_at_idx
  on public.payment_attempts (status, claim_expires_at);

-- ---------------------------------------------------------------------------
-- 4. RLS and privileges
-- ---------------------------------------------------------------------------

alter table public.payment_attempts enable row level security;

revoke all on public.payment_attempts from public, anon, authenticated;
grant all on public.payment_attempts to service_role;

-- No authenticated policies are created. Browser clients cannot read or write
-- payment attempts directly; they must use future server-side flows.

-- ---------------------------------------------------------------------------
-- 5. Internal helpers
-- ---------------------------------------------------------------------------

create or replace function public.payment_attempt_assert_service_role()
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- Real database role check. Do not trust client-controlled JWT/GUC flags.
  if current_user <> 'service_role' then
    raise exception 'Not authorized to manage payment attempts';
  end if;
end $$;

revoke all on function public.payment_attempt_assert_service_role() from public, anon, authenticated;
grant execute on function public.payment_attempt_assert_service_role() to service_role;

create or replace function public.payment_attempt_transition_error(
  _attempt_id uuid,
  _from_status public.payment_attempt_status,
  _to_status public.payment_attempt_status
) returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  raise exception 'Illegal payment attempt transition for %: % -> %', _attempt_id, _from_status, _to_status;
end $$;

revoke all on function public.payment_attempt_transition_error(uuid, public.payment_attempt_status, public.payment_attempt_status)
  from public, anon, authenticated;
grant execute on function public.payment_attempt_transition_error(uuid, public.payment_attempt_status, public.payment_attempt_status)
  to service_role;

-- ---------------------------------------------------------------------------
-- 6. Atomic service-role operations
-- ---------------------------------------------------------------------------
-- All operations are SECURITY INVOKER, require current_user = 'service_role',
-- validate ownership/binding/state, and perform one legal transition in a single
-- transaction. Callers must not split one transition into multiple
-- non-transactional client-side writes.

create or replace function public.claim_payment_attempt(
  _booking_id uuid,
  _user_id uuid,
  _attempt_key text,
  _receipt text,
  _expected_amount_paise bigint,
  _currency text default 'INR',
  _claim_expires_at timestamptz default now() + interval '2 minutes'
) returns public.payment_attempts
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_booking public.bookings;
  v_attempt public.payment_attempts;
  v_conflict public.payment_attempts;
begin
  perform public.payment_attempt_assert_service_role();

  if _booking_id is null or _user_id is null then
    raise exception 'Booking and user are required';
  end if;
  if _attempt_key is null or btrim(_attempt_key) = '' then
    raise exception 'Attempt key is required';
  end if;
  if _receipt is null or btrim(_receipt) = '' then
    raise exception 'Receipt is required';
  end if;
  if _expected_amount_paise is null or _expected_amount_paise <= 0 then
    raise exception 'Expected amount must be positive';
  end if;
  if _currency is null or btrim(_currency) = '' then
    raise exception 'Currency is required';
  end if;
  if _claim_expires_at is null or _claim_expires_at <= now() then
    raise exception 'Claim lease expiry must be in the future';
  end if;

  select * into v_booking
  from public.bookings
  where id = _booking_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  if v_booking.user_id <> _user_id then
    raise exception 'Booking does not belong to user';
  end if;

  if v_booking.status <> 'PENDING' or v_booking.payment_status <> 'REQUIRES_PAYMENT' then
    raise exception 'Booking is not awaiting payment';
  end if;

  if v_booking.payment_expires_at is null or v_booking.payment_expires_at <= now() then
    raise exception 'Payment window has expired';
  end if;

  if round(v_booking.total_price * 110)::bigint <> _expected_amount_paise then
    raise exception 'Expected amount does not match booking total payable';
  end if;

  -- Serialize concurrent claims for the same booking. The partial unique index
  -- is the final DB guard; this lock+check gives a clear conflict error.
  select * into v_conflict
  from public.payment_attempts
  where booking_id = _booking_id
    and status in ('CLAIMED', 'CREATE_PENDING', 'ORDER_CREATED', 'REQUIRES_RECONCILIATION')
  order by created_at desc, id desc
  limit 1
  for update;

  if found then
    raise exception 'An active or reconciliation payment attempt already exists for this booking';
  end if;

  insert into public.payment_attempts (
    booking_id,
    user_id,
    attempt_key,
    receipt,
    expected_amount_paise,
    currency,
    status,
    claim_expires_at,
    updated_at
  ) values (
    _booking_id,
    _user_id,
    btrim(_attempt_key),
    btrim(_receipt),
    _expected_amount_paise,
    btrim(_currency),
    'CLAIMED',
    _claim_expires_at,
    now()
  )
  returning * into v_attempt;

  return v_attempt;
exception
  when unique_violation then
    -- Safe conflict for concurrent inserts/races. Do not guess which unique key
    -- was hit beyond returning a conflict; caller may inspect current state.
    raise exception 'Payment attempt claim conflicts with existing attempt state';
end $$;

revoke all on function public.claim_payment_attempt(uuid, uuid, text, text, bigint, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.claim_payment_attempt(uuid, uuid, text, text, bigint, text, timestamptz)
  to service_role;

create or replace function public.mark_payment_attempt_create_pending(
  _attempt_id uuid,
  _booking_id uuid,
  _user_id uuid,
  _claim_expires_at timestamptz default null
) returns public.payment_attempts
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_attempt public.payment_attempts;
  v_booking public.bookings;
  v_lease timestamptz;
  v_booking_id uuid;
begin
  perform public.payment_attempt_assert_service_role();

  if _attempt_id is null or _booking_id is null or _user_id is null then
    raise exception 'Attempt, booking, and user are required';
  end if;

  -- Standardize lock order: booking first, then attempt.
  select * into v_booking
  from public.bookings
  where id = _booking_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  select * into v_attempt
  from public.payment_attempts
  where id = _attempt_id
  for update;

  if not found then
    raise exception 'Payment attempt not found';
  end if;

  if v_attempt.booking_id <> _booking_id then
    raise exception 'Payment attempt does not match booking/user binding';
  end if;

  if v_attempt.booking_id <> _booking_id or v_attempt.user_id <> _user_id then
    raise exception 'Payment attempt does not match booking/user binding';
  end if;

  if v_booking.user_id <> _user_id then
    raise exception 'Booking does not belong to user';
  end if;

  if v_attempt.status <> 'CLAIMED' then
    perform public.payment_attempt_transition_error(v_attempt.id, v_attempt.status, 'CREATE_PENDING');
  end if;

  if v_booking.status <> 'PENDING' or v_booking.payment_status <> 'REQUIRES_PAYMENT' then
    raise exception 'Booking is not awaiting payment';
  end if;

  if v_booking.payment_expires_at is null or v_booking.payment_expires_at <= now() then
    raise exception 'Payment window has expired';
  end if;

  if round(v_booking.total_price * 110)::bigint <> v_attempt.expected_amount_paise then
    raise exception 'Expected amount does not match booking total payable';
  end if;

  v_lease := coalesce(_claim_expires_at, v_attempt.claim_expires_at);
  if v_lease is null or v_lease <= now() then
    raise exception 'Claim lease must be active before marking CREATE_PENDING';
  end if;

  update public.payment_attempts
  set status = 'CREATE_PENDING',
      claim_expires_at = v_lease,
      updated_at = now()
  where id = _attempt_id
    and status = 'CLAIMED'
  returning * into v_attempt;

  if not found then
    raise exception 'Payment attempt could not be marked CREATE_PENDING';
  end if;

  return v_attempt;
end $$;

revoke all on function public.mark_payment_attempt_create_pending(uuid, uuid, uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.mark_payment_attempt_create_pending(uuid, uuid, uuid, timestamptz)
  to service_role;

create or replace function public.record_payment_attempt_order_created(
  _attempt_id uuid,
  _booking_id uuid,
  _user_id uuid,
  _razorpay_order_id text
) returns public.payment_attempts
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_attempt public.payment_attempts;
  v_booking public.bookings;
  v_booking_id uuid;
begin
  perform public.payment_attempt_assert_service_role();

  if _attempt_id is null or _booking_id is null or _user_id is null then
    raise exception 'Attempt, booking, and user are required';
  end if;
  if _razorpay_order_id is null or btrim(_razorpay_order_id) = '' then
    raise exception 'Razorpay order id is required';
  end if;

  -- Standardize lock order: booking first, then attempt.
  select * into v_booking
  from public.bookings
  where id = _booking_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  select * into v_attempt
  from public.payment_attempts
  where id = _attempt_id
  for update;

  if not found then
    raise exception 'Payment attempt not found';
  end if;

  if v_attempt.booking_id <> _booking_id then
    raise exception 'Payment attempt does not match booking/user binding';
  end if;

  if v_attempt.booking_id <> _booking_id or v_attempt.user_id <> _user_id then
    raise exception 'Payment attempt does not match booking/user binding';
  end if;

  if v_booking.user_id <> _user_id then
    raise exception 'Booking does not belong to user';
  end if;

  if v_attempt.status <> 'CREATE_PENDING' then
    perform public.payment_attempt_transition_error(v_attempt.id, v_attempt.status, 'ORDER_CREATED');
  end if;

  if v_booking.status <> 'PENDING' or v_booking.payment_status <> 'REQUIRES_PAYMENT' then
    raise exception 'Booking is not awaiting payment';
  end if;

  if v_booking.payment_expires_at is null or v_booking.payment_expires_at <= now() then
    raise exception 'Payment window has expired';
  end if;

  if round(v_booking.total_price * 110)::bigint <> v_attempt.expected_amount_paise then
    raise exception 'Expected amount does not match booking total payable';
  end if;

  if v_attempt.razorpay_order_id is not null and v_attempt.razorpay_order_id <> btrim(_razorpay_order_id) then
    raise exception 'Payment attempt is already bound to a different Razorpay order';
  end if;

  update public.payment_attempts
  set status = 'ORDER_CREATED',
      razorpay_order_id = btrim(_razorpay_order_id),
      order_created_at = coalesce(v_attempt.order_created_at, now()),
      updated_at = now()
  where id = _attempt_id
    and status = 'CREATE_PENDING'
  returning * into v_attempt;

  if not found then
    raise exception 'Payment attempt could not be marked ORDER_CREATED';
  end if;

  return v_attempt;
end $$;

revoke all on function public.record_payment_attempt_order_created(uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.record_payment_attempt_order_created(uuid, uuid, uuid, text)
  to service_role;

create or replace function public.mark_payment_attempt_failed_safe(
  _attempt_id uuid,
  _booking_id uuid,
  _user_id uuid,
  _failure_code text default null,
  _failure_reason text default null
) returns public.payment_attempts
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_attempt public.payment_attempts;
  v_booking public.bookings;
  v_booking_id uuid;
begin
  perform public.payment_attempt_assert_service_role();

  if _attempt_id is null or _booking_id is null or _user_id is null then
    raise exception 'Attempt, booking, and user are required';
  end if;
  if _failure_code is not null and btrim(_failure_code) = '' then
    raise exception 'Failure code must be null or non-empty';
  end if;
  if _failure_reason is not null and btrim(_failure_reason) = '' then
    raise exception 'Failure reason must be null or non-empty';
  end if;

  -- Standardize lock order: booking first, then attempt.
  select * into v_booking
  from public.bookings
  where id = _booking_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  select * into v_attempt
  from public.payment_attempts
  where id = _attempt_id
  for update;

  if not found then
    raise exception 'Payment attempt not found';
  end if;

  if v_attempt.booking_id <> _booking_id then
    raise exception 'Payment attempt does not match booking/user binding';
  end if;

  if v_attempt.booking_id <> _booking_id or v_attempt.user_id <> _user_id then
    raise exception 'Payment attempt does not match booking/user binding';
  end if;

  if v_booking.user_id <> _user_id then
    raise exception 'Booking does not belong to user';
  end if;

  if v_attempt.status not in ('CLAIMED', 'CREATE_PENDING') then
    perform public.payment_attempt_transition_error(v_attempt.id, v_attempt.status, 'FAILED_SAFE');
  end if;

  -- FAILED_SAFE is allowed only when no Razorpay order is known to exist for
  -- this attempt. The caller must prove external safety before calling.
  if v_attempt.razorpay_order_id is not null then
    raise exception 'Cannot mark attempt FAILED_SAFE when a Razorpay order is attached to the attempt';
  end if;

  update public.payment_attempts
  set status = 'FAILED_SAFE',
      failure_code = nullif(btrim(_failure_code), ''),
      failure_reason = nullif(btrim(_failure_reason), ''),
      claim_expires_at = null,
      updated_at = now()
  where id = _attempt_id
    and status in ('CLAIMED', 'CREATE_PENDING')
    and razorpay_order_id is null
  returning * into v_attempt;

  if not found then
    raise exception 'Payment attempt could not be marked FAILED_SAFE';
  end if;

  return v_attempt;
end $$;

revoke all on function public.mark_payment_attempt_failed_safe(uuid, uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.mark_payment_attempt_failed_safe(uuid, uuid, uuid, text, text)
  to service_role;

create or replace function public.mark_payment_attempt_requires_reconciliation(
  _attempt_id uuid,
  _booking_id uuid,
  _user_id uuid,
  _failure_code text default null,
  _failure_reason text default null
) returns public.payment_attempts
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_attempt public.payment_attempts;
  v_booking public.bookings;
  v_booking_id uuid;
begin
  perform public.payment_attempt_assert_service_role();

  if _attempt_id is null or _booking_id is null or _user_id is null then
    raise exception 'Attempt, booking, and user are required';
  end if;
  if _failure_code is not null and btrim(_failure_code) = '' then
    raise exception 'Failure code must be null or non-empty';
  end if;
  if _failure_reason is not null and btrim(_failure_reason) = '' then
    raise exception 'Failure reason must be null or non-empty';
  end if;

  -- Standardize lock order: booking first, then attempt.
  select * into v_booking
  from public.bookings
  where id = _booking_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  select * into v_attempt
  from public.payment_attempts
  where id = _attempt_id
  for update;

  if not found then
    raise exception 'Payment attempt not found';
  end if;

  if v_attempt.booking_id <> _booking_id then
    raise exception 'Payment attempt does not match booking/user binding';
  end if;

  if v_attempt.booking_id <> _booking_id or v_attempt.user_id <> _user_id then
    raise exception 'Payment attempt does not match booking/user binding';
  end if;

  if v_booking.user_id <> _user_id then
    raise exception 'Booking does not belong to user';
  end if;

  if v_attempt.status not in ('CLAIMED', 'CREATE_PENDING', 'ORDER_CREATED') then
    perform public.payment_attempt_transition_error(v_attempt.id, v_attempt.status, 'REQUIRES_RECONCILIATION');
  end if;

  -- Ambiguous outcomes must never be converted into FAILED_SAFE. A stale lease
  -- does not imply Razorpay failed to create an order.
  update public.payment_attempts
  set status = 'REQUIRES_RECONCILIATION',
      failure_code = nullif(btrim(_failure_code), ''),
      failure_reason = nullif(btrim(_failure_reason), ''),
      claim_expires_at = null,
      reconciliation_requested_at = coalesce(v_attempt.reconciliation_requested_at, now()),
      reconciled_at = null,
      updated_at = now()
  where id = _attempt_id
    and status in ('CLAIMED', 'CREATE_PENDING', 'ORDER_CREATED')
  returning * into v_attempt;

  if not found then
    raise exception 'Payment attempt could not be marked REQUIRES_RECONCILIATION';
  end if;

  return v_attempt;
end $$;

revoke all on function public.mark_payment_attempt_requires_reconciliation(uuid, uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.mark_payment_attempt_requires_reconciliation(uuid, uuid, uuid, text, text)
  to service_role;

create or replace function public.resolve_payment_attempt_reconciliation(
  _attempt_id uuid,
  _booking_id uuid,
  _user_id uuid,
  _resolution public.payment_attempt_status,
  _failure_code text default null,
  _failure_reason text default null
) returns public.payment_attempts
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_attempt public.payment_attempts;
  v_booking public.bookings;
  v_booking_id uuid;
begin
  perform public.payment_attempt_assert_service_role();

  if _attempt_id is null or _booking_id is null or _user_id is null then
    raise exception 'Attempt, booking, and user are required';
  end if;
  if _resolution not in ('SUPERSEDED', 'FAILED_SAFE') then
    raise exception 'Reconciliation resolution must be SUPERSEDED or FAILED_SAFE';
  end if;
  if _failure_code is not null and btrim(_failure_code) = '' then
    raise exception 'Failure code must be null or non-empty';
  end if;
  if _failure_reason is not null and btrim(_failure_reason) = '' then
    raise exception 'Failure reason must be null or non-empty';
  end if;

  -- Standardize lock order: booking first, then attempt.
  select * into v_booking
  from public.bookings
  where id = _booking_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  select * into v_attempt
  from public.payment_attempts
  where id = _attempt_id
  for update;

  if not found then
    raise exception 'Payment attempt not found';
  end if;

  if v_attempt.booking_id <> _booking_id then
    raise exception 'Payment attempt does not match booking/user binding';
  end if;

  if v_attempt.booking_id <> _booking_id or v_attempt.user_id <> _user_id then
    raise exception 'Payment attempt does not match booking/user binding';
  end if;

  if v_booking.user_id <> _user_id then
    raise exception 'Booking does not belong to user';
  end if;

  if v_attempt.status <> 'REQUIRES_RECONCILIATION' then
    perform public.payment_attempt_transition_error(v_attempt.id, v_attempt.status, _resolution);
  end if;

  if _resolution = 'FAILED_SAFE' and v_attempt.razorpay_order_id is not null then
    raise exception 'Cannot resolve reconciliation as FAILED_SAFE when a Razorpay order is known';
  end if;

  update public.payment_attempts
  set status = _resolution,
      failure_code = coalesce(nullif(btrim(_failure_code), ''), v_attempt.failure_code),
      failure_reason = coalesce(nullif(btrim(_failure_reason), ''), v_attempt.failure_reason),
      claim_expires_at = null,
      reconciled_at = now(),
      updated_at = now()
  where id = _attempt_id
    and status = 'REQUIRES_RECONCILIATION'
  returning * into v_attempt;

  if not found then
    raise exception 'Payment attempt could not be resolved';
  end if;

  return v_attempt;
end $$;

revoke all on function public.resolve_payment_attempt_reconciliation(uuid, uuid, uuid, public.payment_attempt_status, text, text)
  from public, anon, authenticated;
grant execute on function public.resolve_payment_attempt_reconciliation(uuid, uuid, uuid, public.payment_attempt_status, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 7. Attach existing Razorpay order to booking
-- ---------------------------------------------------------------------------
-- This RPC binds a previously created Razorpay order to a payable booking.
-- It does not confirm payment, does not set amount_paid_paise/paid_at, and does
-- not change booking/payment confirmation status.

create or replace function public.attach_booking_razorpay_order(
  _booking_id uuid,
  _user_id uuid,
  _attempt_id uuid,
  _razorpay_order_id text,
  _expected_amount_paise bigint
) returns public.bookings
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_booking public.bookings;
  v_attempt public.payment_attempts;
  v_expected_paise bigint;
begin
  -- Real database role check, not a client-controlled JWT/GUC flag.
  if current_user <> 'service_role' then
    raise exception 'Not authorized to attach payment orders';
  end if;

  if _booking_id is null
     or _user_id is null
     or _attempt_id is null
     or _razorpay_order_id is null
     or btrim(_razorpay_order_id) = ''
     or _expected_amount_paise is null
     or _expected_amount_paise <= 0 then
    raise exception 'Invalid payment order attachment';
  end if;

  -- Lock booking row first, then attempt row, for a stable lock order.
  select * into v_booking
  from public.bookings
  where id = _booking_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  select * into v_attempt
  from public.payment_attempts
  where id = _attempt_id
  for update;

  if not found then
    raise exception 'Payment attempt not found';
  end if;

  -- Attempt-to-booking/user/amount binding.
  if v_attempt.booking_id <> _booking_id then
    raise exception 'Payment attempt does not belong to booking';
  end if;

  if v_attempt.user_id <> _user_id then
    raise exception 'Payment attempt does not belong to user';
  end if;

  if v_booking.user_id <> _user_id then
    raise exception 'Booking does not belong to user';
  end if;

  if v_attempt.expected_amount_paise <> _expected_amount_paise then
    raise exception 'Payment attempt amount does not match expected amount';
  end if;

  v_expected_paise := round(v_booking.total_price * 110)::bigint;
  if v_expected_paise <> _expected_amount_paise then
    raise exception 'Expected amount does not match booking total payable';
  end if;

  if v_booking.status <> 'PENDING' then
    raise exception 'Booking cannot receive a payment order from its current status';
  end if;

  if v_booking.payment_status <> 'REQUIRES_PAYMENT' then
    raise exception 'Booking payment state cannot receive a payment order';
  end if;

  if v_booking.payment_expires_at is null or v_booking.payment_expires_at <= now() then
    raise exception 'Payment window has expired';
  end if;

  if v_attempt.razorpay_order_id is null or btrim(v_attempt.razorpay_order_id) = '' then
    raise exception 'Payment attempt has no Razorpay order';
  end if;

  if v_attempt.razorpay_order_id <> btrim(_razorpay_order_id) then
    raise exception 'Razorpay order does not match payment attempt';
  end if;

  -- Idempotent replay is allowed only when the attempt is already ATTACHED and
  -- the order ID is exactly the same.
  if v_attempt.status = 'ATTACHED' then
    if v_attempt.razorpay_order_id = btrim(_razorpay_order_id)
       and v_booking.razorpay_order_id = btrim(_razorpay_order_id) then
      return v_booking;
    end if;
    raise exception 'Payment attempt is already attached to a different order';
  end if;

  if v_attempt.status <> 'ORDER_CREATED' then
    raise exception 'Payment attempt is not in an attachable state';
  end if;

  if v_booking.razorpay_order_id is not null
     and v_booking.razorpay_order_id <> btrim(_razorpay_order_id) then
    raise exception 'Booking already has a different Razorpay order attached';
  end if;

  -- Mark this transaction as a trusted payment operation only after every
  -- invariant has passed. validate_booking() permits trusted payment-context
  -- updates but still blocks non-trusted payment-field edits.
  perform pg_catalog.set_config(
    'smartpark.payment_operation_token',
    public.payment_operation_token(),
    true
  );

  update public.bookings
  set razorpay_order_id = btrim(_razorpay_order_id),
      updated_at = now()
  where id = _booking_id
  returning * into v_booking;

  update public.payment_attempts
  set status = 'ATTACHED',
      attached_at = coalesce(v_attempt.attached_at, now()),
      claim_expires_at = null,
      updated_at = now()
  where id = _attempt_id
    and status = 'ORDER_CREATED'
    and razorpay_order_id = btrim(_razorpay_order_id)
  returning * into v_attempt;

  if not found then
    perform pg_catalog.set_config('smartpark.payment_operation_token', '', true);
    raise exception 'Payment attempt could not be attached';
  end if;

  perform pg_catalog.set_config('smartpark.payment_operation_token', '', true);

  return v_booking;
end $$;

revoke all on function public.attach_booking_razorpay_order(uuid, uuid, uuid, text, bigint)
  from public, anon, authenticated;
grant execute on function public.attach_booking_razorpay_order(uuid, uuid, uuid, text, bigint)
  to service_role;


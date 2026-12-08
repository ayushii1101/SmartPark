-- SmartPark Razorpay Phase 2 foundation: webhook event processing (review only).
--
-- Builds on 0003_payment_foundation.sql payment_events. Adds durable processing
-- lifecycle, lease/claim fields, and atomic claim RPCs for idempotent webhook
-- handling. No Razorpay API calls. Local review only; do not apply.

-- ---------------------------------------------------------------------------
-- 1. Processing status enum
-- ---------------------------------------------------------------------------

create type public.payment_event_status as enum (
  'RECEIVED',
  'PROCESSING',
  'PROCESSED',
  'FAILED_RETRYABLE',
  'FAILED_TERMINAL'
);

-- ---------------------------------------------------------------------------
-- 2. Extend payment_events
-- ---------------------------------------------------------------------------

alter table public.payment_events
  add column status public.payment_event_status not null default 'RECEIVED',
  add column processing_attempts integer not null default 0 check (processing_attempts >= 0),
  add column processing_started_at timestamptz,
  add column processed_at timestamptz,
  add column next_retry_at timestamptz,
  add column last_error_code text,
  add column last_error_message text,
  add column lock_owner text,
  add column lock_expires_at timestamptz,
  add column updated_at timestamptz not null default now();

alter table public.payment_events
  add constraint payment_events_last_error_code_present check (
    last_error_code is null or btrim(last_error_code) <> ''
  ),
  add constraint payment_events_last_error_message_present check (
    last_error_message is null or btrim(last_error_message) <> ''
  ),
  add constraint payment_events_lock_owner_present check (
    lock_owner is null or btrim(lock_owner) <> ''
  ),
  add constraint payment_events_processed_timestamp check (
    status <> 'PROCESSED' or processed_at is not null
  ),
  add constraint payment_events_retry_timestamp check (
    status <> 'FAILED_RETRYABLE' or next_retry_at is not null
  );

create index payment_events_status_next_retry_at_idx
  on public.payment_events (status, next_retry_at);

create index payment_events_lock_expires_at_idx
  on public.payment_events (lock_expires_at)
  where status = 'PROCESSING';

-- ---------------------------------------------------------------------------
-- 3. Service-role helpers
-- ---------------------------------------------------------------------------

create or replace function public.payment_event_assert_service_role()
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user <> 'service_role' then
    raise exception 'Not authorized to manage payment events';
  end if;
end $$;

revoke all on function public.payment_event_assert_service_role() from public, anon, authenticated;
grant execute on function public.payment_event_assert_service_role() to service_role;

-- ---------------------------------------------------------------------------
-- 4. Durable receipt / idempotent insert
-- ---------------------------------------------------------------------------

create or replace function public.receive_payment_event(
  _event_id text,
  _event_type text,
  _booking_id uuid default null,
  _razorpay_order_id text default null,
  _razorpay_payment_id text default null,
  _amount_paise bigint default null,
  _payload jsonb default null
) returns public.payment_events
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.payment_events;
begin
  perform public.payment_event_assert_service_role();

  if _event_id is null or btrim(_event_id) = '' then
    raise exception 'Event id is required';
  end if;
  if _event_type is null or btrim(_event_type) = '' then
    raise exception 'Event type is required';
  end if;
  if _amount_paise is not null and _amount_paise < 0 then
    raise exception 'Amount must be non-negative';
  end if;

  insert into public.payment_events (
    event_id,
    event_type,
    booking_id,
    razorpay_order_id,
    razorpay_payment_id,
    amount_paise,
    payload,
    status,
    updated_at
  ) values (
    btrim(_event_id),
    btrim(_event_type),
    _booking_id,
    nullif(btrim(_razorpay_order_id), ''),
    nullif(btrim(_razorpay_payment_id), ''),
    _amount_paise,
    _payload,
    'RECEIVED',
    now()
  )
  on conflict (event_id) do nothing
  returning * into v_event;

  if found then
    return v_event;
  end if;

  select * into v_event
  from public.payment_events
  where event_id = btrim(_event_id);

  return v_event;
end $$;

revoke all on function public.receive_payment_event(text, text, uuid, text, text, bigint, jsonb)
  from public, anon, authenticated;
grant execute on function public.receive_payment_event(text, text, uuid, text, text, bigint, jsonb)
  to service_role;

-- ---------------------------------------------------------------------------
-- 5. Atomic claim / processing lifecycle
-- ---------------------------------------------------------------------------

create or replace function public.claim_payment_event(
  _event_id text,
  _lock_owner text,
  _lease_seconds integer default 60
) returns public.payment_events
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.payment_events;
begin
  perform public.payment_event_assert_service_role();

  if _event_id is null or btrim(_event_id) = '' then
    raise exception 'Event id is required';
  end if;
  if _lock_owner is null or btrim(_lock_owner) = '' then
    raise exception 'Lock owner is required';
  end if;
  if _lease_seconds is null or _lease_seconds <= 0 then
    raise exception 'Lease seconds must be positive';
  end if;

  update public.payment_events
  set status = 'PROCESSING',
      processing_attempts = processing_attempts + 1,
      processing_started_at = now(),
      lock_owner = btrim(_lock_owner),
      lock_expires_at = now() + make_interval(secs => _lease_seconds),
      updated_at = now()
  where event_id = btrim(_event_id)
    and (
      (status in ('RECEIVED', 'FAILED_RETRYABLE') and (next_retry_at is null or next_retry_at <= now()))
      or (status = 'PROCESSING' and lock_expires_at is not null and lock_expires_at < now())
    )
  returning * into v_event;

  return v_event;
end $$;

revoke all on function public.claim_payment_event(text, text, integer)
  from public, anon, authenticated;
grant execute on function public.claim_payment_event(text, text, integer)
  to service_role;

create or replace function public.mark_payment_event_processed(
  _event_id text,
  _lock_owner text
) returns public.payment_events
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.payment_events;
begin
  perform public.payment_event_assert_service_role();

  update public.payment_events
  set status = 'PROCESSED',
      processed_at = coalesce(processed_at, now()),
      next_retry_at = null,
      last_error_code = null,
      last_error_message = null,
      lock_owner = null,
      lock_expires_at = null,
      updated_at = now()
  where event_id = btrim(_event_id)
    and (
      status = 'PROCESSED'
      or (status = 'PROCESSING' and lock_owner = btrim(_lock_owner))
    )
  returning * into v_event;

  return v_event;
end $$;

revoke all on function public.mark_payment_event_processed(text, text)
  from public, anon, authenticated;
grant execute on function public.mark_payment_event_processed(text, text)
  to service_role;

create or replace function public.mark_payment_event_retryable(
  _event_id text,
  _lock_owner text,
  _error_code text,
  _error_message text,
  _next_retry_at timestamptz
) returns public.payment_events
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.payment_events;
begin
  perform public.payment_event_assert_service_role();

  if _next_retry_at is null then
    raise exception 'Next retry time is required';
  end if;

  update public.payment_events
  set status = 'FAILED_RETRYABLE',
      next_retry_at = _next_retry_at,
      last_error_code = nullif(btrim(_error_code), ''),
      last_error_message = left(nullif(btrim(_error_message), ''), 1000),
      lock_owner = null,
      lock_expires_at = null,
      updated_at = now()
  where event_id = btrim(_event_id)
    and status = 'PROCESSING'
    and lock_owner = btrim(_lock_owner)
  returning * into v_event;

  return v_event;
end $$;

revoke all on function public.mark_payment_event_retryable(text, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.mark_payment_event_retryable(text, text, text, text, timestamptz)
  to service_role;

create or replace function public.mark_payment_event_terminal(
  _event_id text,
  _lock_owner text,
  _error_code text,
  _error_message text
) returns public.payment_events
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.payment_events;
begin
  perform public.payment_event_assert_service_role();

  update public.payment_events
  set status = 'FAILED_TERMINAL',
      next_retry_at = null,
      last_error_code = nullif(btrim(_error_code), ''),
      last_error_message = left(nullif(btrim(_error_message), ''), 1000),
      lock_owner = null,
      lock_expires_at = null,
      updated_at = now()
  where event_id = btrim(_event_id)
    and status = 'PROCESSING'
    and lock_owner = btrim(_lock_owner)
  returning * into v_event;

  return v_event;
end $$;

revoke all on function public.mark_payment_event_terminal(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.mark_payment_event_terminal(text, text, text, text)
  to service_role;

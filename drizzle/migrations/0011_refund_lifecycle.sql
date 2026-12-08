-- SmartPark refund lifecycle.
--
-- Depends on 0000-0010. Additive only. This migration adds durable refund
-- records, an immutable refund event history, service-role-only refund
-- operations, and the minimum booking-trigger / Guard changes required to
-- support the confirmed refund policy:
--
--   * cancelled before the authoritative session start -> 100% of captured
--   * cancelled after the authoritative session start  -> 50% of captured
--
-- The refund base is always the captured amount in integer paise
-- (bookings.amount_paid_paise / bookings.razorpay_payment_id). Commission and
-- the existing booking bill are untouched.
--
-- Important: this migration is forward-only and must NOT be applied
-- automatically. Apply it in order after 0010 in a non-production / Razorpay
-- Test Mode project.

-- ---------------------------------------------------------------------------
-- 1. Refund status enum
-- ---------------------------------------------------------------------------

do $$
begin
  create type public.refund_status as enum ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED');
exception
  when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Private trusted refund-operation marker
-- ---------------------------------------------------------------------------
-- Mirrors the payment operation token from 0003. Only a service-role function
-- can read the token. validate_booking() trusts an update only when the
-- transaction-local GUC matches it.

create table if not exists public.refund_operation_tokens (
  singleton boolean primary key default true check (singleton),
  token text not null
);

insert into public.refund_operation_tokens (singleton, token)
select true, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
where not exists (select 1 from public.refund_operation_tokens where singleton = true);

alter table public.refund_operation_tokens enable row level security;
revoke all on public.refund_operation_tokens from public, anon, authenticated, service_role;

create or replace function public.refund_operation_token()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select token from public.refund_operation_tokens where singleton = true
$$;

revoke all on function public.refund_operation_token() from public, anon, authenticated;
grant execute on function public.refund_operation_token() to service_role;

create or replace function public.is_trusted_refund_context()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    pg_catalog.current_setting('smartpark.refund_operation_token', true)
      = public.refund_operation_token(),
    false
  )
$$;

revoke all on function public.is_trusted_refund_context() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Refund tables
-- ---------------------------------------------------------------------------

create table if not exists public.booking_refunds (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  payment_attempt_id uuid references public.payment_attempts(id) on delete restrict,
  razorpay_order_id text,
  razorpay_payment_id text not null,
  razorpay_refund_id text,
  amount_paise bigint not null check (amount_paise > 0),
  refund_percentage smallint not null check (refund_percentage between 1 and 100),
  reason text not null,
  status public.refund_status not null default 'PENDING',
  requested_by uuid not null references public.profiles(id) on delete restrict,
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  failed_at timestamptz,
  failure_code text,
  failure_reason text,
  idempotency_key text not null,
  attempt_no integer not null default 1 check (attempt_no > 0),
  reconciliation_required boolean not null default false,
  reconciliation_requested_at timestamptz,
  reconciled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint booking_refunds_reason_present check (btrim(reason) <> '' and char_length(reason) <= 500),
  constraint booking_refunds_payment_id_present check (btrim(razorpay_payment_id) <> ''),
  constraint booking_refunds_razorpay_refund_id_present check (
    razorpay_refund_id is null or btrim(razorpay_refund_id) <> ''
  ),
  constraint booking_refunds_idempotency_key_present check (
    btrim(idempotency_key) <> '' and char_length(idempotency_key) >= 10
  ),
  constraint booking_refunds_failure_code_present check (
    failure_code is null or btrim(failure_code) <> ''
  ),
  constraint booking_refunds_failure_reason_present check (
    failure_reason is null or btrim(failure_reason) <> ''
  ),
  constraint booking_refunds_processed_timestamp check (
    status <> 'PROCESSED' or processed_at is not null
  ),
  constraint booking_refunds_failed_timestamp check (
    status <> 'FAILED' or failed_at is not null
  ),
  constraint booking_refunds_reconciliation_timestamp check (
    reconciliation_required = false or reconciliation_requested_at is not null
  )
);

comment on table public.booking_refunds is
  'Durable Razorpay refund ledger. Service-role only writes; customers/owners/admin read through RLS or limited RPCs.';
comment on column public.booking_refunds.amount_paise is
  'Server-calculated refund amount in integer paise. Never accepted from a browser.';
comment on column public.booking_refunds.razorpay_refund_id is
  'Razorpay refund id. Terminal status is only recorded from Razorpay responses/webhooks.';
comment on column public.booking_refunds.idempotency_key is
  'Local idempotency key sent to Razorpay as X-Refund-Idempotency. Retries of one logical request reuse it.';

create table if not exists public.booking_refund_events (
  id uuid primary key default gen_random_uuid(),
  refund_id uuid not null references public.booking_refunds(id) on delete restrict,
  event_type text not null,
  status public.refund_status,
  source text not null,
  actor_id uuid references public.profiles(id) on delete restrict,
  event_id text,
  razorpay_refund_id text,
  amount_paise bigint,
  detail jsonb,
  created_at timestamptz not null default now(),

  constraint booking_refund_events_type_present check (btrim(event_type) <> ''),
  constraint booking_refund_events_source_present check (btrim(source) <> ''),
  constraint booking_refund_events_amount_non_negative check (
    amount_paise is null or amount_paise >= 0
  )
);

comment on table public.booking_refund_events is
  'Immutable refund audit history. Rows cannot be updated or deleted.';

-- ---------------------------------------------------------------------------
-- 4. Indexes and concurrency constraints
-- ---------------------------------------------------------------------------

create unique index if not exists booking_refunds_idempotency_key_key
  on public.booking_refunds (idempotency_key);

create unique index if not exists booking_refunds_booking_attempt_key
  on public.booking_refunds (booking_id, attempt_no);

create unique index if not exists booking_refunds_razorpay_refund_id_key
  on public.booking_refunds (razorpay_refund_id)
  where razorpay_refund_id is not null;

-- A booking can only have one in-flight refund at a time. Failed rows do not
-- block a later retry attempt; the retry is inserted as a new attempt row.
create unique index if not exists booking_refunds_active_booking_key
  on public.booking_refunds (booking_id)
  where status in ('PENDING', 'PROCESSING');

create index if not exists booking_refunds_booking_created_at_idx
  on public.booking_refunds (booking_id, created_at desc);

create index if not exists booking_refunds_status_requested_at_idx
  on public.booking_refunds (status, requested_at desc);

create index if not exists booking_refunds_reconciliation_idx
  on public.booking_refunds (reconciliation_required, requested_at)
  where reconciliation_required = true;

create index if not exists booking_refund_events_refund_created_at_idx
  on public.booking_refund_events (refund_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. RLS and privileges
-- ---------------------------------------------------------------------------

alter table public.booking_refunds enable row level security;
alter table public.booking_refund_events enable row level security;

revoke all on public.booking_refunds from public, anon, authenticated;
revoke all on public.booking_refund_events from public, anon, authenticated;
grant select on public.booking_refunds to authenticated;
grant select on public.booking_refund_events to authenticated;
grant all on public.booking_refunds to service_role;
grant all on public.booking_refund_events to service_role;

drop policy if exists "refund read" on public.booking_refunds;
create policy "refund read" on public.booking_refunds
  for select to authenticated
  using (
    requested_by = auth.uid()
    or public.has_role(auth.uid(), 'admin')
    or exists (
      select 1
      from public.bookings b
      where b.id = booking_refunds.booking_id
        and b.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.bookings b
      join public.parking_spaces s on s.id = b.space_id
      join public.parking_listings l on l.id = s.listing_id
      where b.id = booking_refunds.booking_id
        and l.owner_id = auth.uid()
    )
  );

drop policy if exists "refund event read" on public.booking_refund_events;
create policy "refund event read" on public.booking_refund_events
  for select to authenticated
  using (
    exists (
      select 1
      from public.booking_refunds r
      where r.id = booking_refund_events.refund_id
        and (
          r.requested_by = auth.uid()
          or public.has_role(auth.uid(), 'admin')
          or exists (
            select 1
            from public.bookings b
            where b.id = r.booking_id
              and b.user_id = auth.uid()
          )
          or exists (
            select 1
            from public.bookings b
            join public.parking_spaces s on s.id = b.space_id
            join public.parking_listings l on l.id = s.listing_id
            where b.id = r.booking_id
              and l.owner_id = auth.uid()
          )
        )
    )
  );

-- Direct writes are deliberately not granted. All refund writes flow through
-- the service-role RPCs below.

-- ---------------------------------------------------------------------------
-- 6. Validation and immutability triggers
-- ---------------------------------------------------------------------------

create or replace function public.refund_assert_service_role()
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user <> 'service_role' then
    raise exception 'Not authorized to manage refunds';
  end if;
end $$;

revoke all on function public.refund_assert_service_role() from public, anon, authenticated;
grant execute on function public.refund_assert_service_role() to service_role;

create or replace function public.validate_booking_refund()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
  v_total bigint;
begin
  if tg_op = 'UPDATE' then
    -- Financial, ownership and identity fields are immutable after insert.
    if new.booking_id is distinct from old.booking_id
       or new.payment_attempt_id is distinct from old.payment_attempt_id
       or new.razorpay_order_id is distinct from old.razorpay_order_id
       or new.razorpay_payment_id is distinct from old.razorpay_payment_id
       or new.amount_paise is distinct from old.amount_paise
       or new.refund_percentage is distinct from old.refund_percentage
       or new.reason is distinct from old.reason
       or new.requested_by is distinct from old.requested_by
       or new.idempotency_key is distinct from old.idempotency_key
       or new.attempt_no is distinct from old.attempt_no then
      raise exception 'Refund financial details cannot be edited';
    end if;

    new.updated_at := now();
    return new;
  end if;

  select * into v_booking
  from public.bookings
  where id = new.booking_id;

  if not found then
    raise exception 'Booking not found';
  end if;

  if v_booking.payment_status <> 'PAID'
     or v_booking.razorpay_payment_id is null
     or btrim(v_booking.razorpay_payment_id) = ''
     or coalesce(v_booking.amount_paid_paise, 0) <= 0 then
    raise exception 'Booking has no captured payment to refund';
  end if;

  if new.razorpay_payment_id is distinct from v_booking.razorpay_payment_id then
    raise exception 'Refund payment does not match the captured payment';
  end if;

  if new.amount_paise <= 0 or new.amount_paise > v_booking.amount_paid_paise then
    raise exception 'Refund amount exceeds the captured payment amount';
  end if;

  select coalesce(sum(r.amount_paise), 0)
  into v_total
  from public.booking_refunds r
  where r.booking_id = new.booking_id
    and r.status in ('PENDING', 'PROCESSING', 'PROCESSED');

  if v_total + new.amount_paise > v_booking.amount_paid_paise then
    raise exception 'Cumulative refunds cannot exceed the captured payment amount';
  end if;

  new.updated_at := now();
  return new;
end $$;

revoke all on function public.validate_booking_refund() from public, anon, authenticated, service_role;

drop trigger if exists booking_refunds_validate on public.booking_refunds;
create trigger booking_refunds_validate
  before insert or update on public.booking_refunds
  for each row execute function public.validate_booking_refund();

create or replace function public.prevent_booking_refund_event_mutation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  raise exception 'Refund history is immutable';
end $$;

revoke all on function public.prevent_booking_refund_event_mutation() from public, anon, authenticated, service_role;

drop trigger if exists booking_refund_events_immutable on public.booking_refund_events;
create trigger booking_refund_events_immutable
  before update or delete on public.booking_refund_events
  for each row execute function public.prevent_booking_refund_event_mutation();

-- ---------------------------------------------------------------------------
-- 7. Refund quote (authoritative, server-side calculation)
-- ---------------------------------------------------------------------------

create or replace function public.booking_refund_quote(_booking_id uuid)
returns table (
  captured_amount_paise bigint,
  refund_percentage smallint,
  refund_amount_paise bigint,
  session_started boolean,
  session_started_at timestamptz,
  already_refunded_paise bigint,
  pending_refund_paise bigint,
  remaining_refundable_paise bigint
)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
  v_started boolean;
  v_percentage smallint;
  v_policy bigint;
  v_processed bigint;
  v_pending bigint;
  v_remaining bigint;
begin
  if _booking_id is null then
    raise exception 'Booking is required';
  end if;

  select * into v_booking from public.bookings where id = _booking_id;
  if not found then
    raise exception 'Booking not found';
  end if;

  -- security invoker: current_user is the real caller. Service-role calls run
  -- with RLS bypassed; authenticated customers only see their own bookings via
  -- RLS, and we additionally reject non-owners explicitly.
  if current_user <> 'service_role' then
    if auth.uid() is null or v_booking.user_id <> auth.uid() then
      raise exception 'Not authorized to view this refund';
    end if;
  end if;

  if v_booking.payment_status <> 'PAID'
     or v_booking.razorpay_payment_id is null
     or btrim(v_booking.razorpay_payment_id) = ''
     or coalesce(v_booking.amount_paid_paise, 0) <= 0 then
    raise exception 'Booking has no captured payment to refund';
  end if;

  -- Authoritative session start: an actual Guard entry wins; otherwise the
  -- scheduled start_time is the fallback cutoff.
  v_started := coalesce(v_booking.entry_verified_at, v_booking.start_time) <= now();
  v_percentage := case when v_started then 50 else 100 end;
  v_policy := round(v_booking.amount_paid_paise::numeric * v_percentage / 100)::bigint;

  select coalesce(sum(r.amount_paise), 0)
  into v_processed
  from public.booking_refunds r
  where r.booking_id = _booking_id
    and r.status = 'PROCESSED';

  select coalesce(sum(r.amount_paise), 0)
  into v_pending
  from public.booking_refunds r
  where r.booking_id = _booking_id
    and r.status in ('PENDING', 'PROCESSING');

  v_remaining := greatest(0, v_booking.amount_paid_paise - v_processed - v_pending);

  return query
    select
      v_booking.amount_paid_paise,
      v_percentage,
      least(v_policy, v_remaining),
      v_started,
      coalesce(v_booking.entry_verified_at, v_booking.start_time),
      v_processed,
      v_pending,
      v_remaining;
end $$;

revoke all on function public.booking_refund_quote(uuid) from public, anon, authenticated;
grant execute on function public.booking_refund_quote(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Service-role refund operations
-- ---------------------------------------------------------------------------

create or replace function public.cancel_booking_without_refund(
  _booking_id uuid,
  _user_id uuid,
  _requested_by uuid,
  _reason text default 'Customer cancelled booking'
) returns public.bookings
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_booking public.bookings;
begin
  perform public.refund_assert_service_role();

  if _booking_id is null or _user_id is null or _requested_by is null then
    raise exception 'Booking, user and requester are required';
  end if;

  select * into v_booking from public.bookings where id = _booking_id for update;
  if not found then
    raise exception 'Booking not found';
  end if;

  if v_booking.user_id <> _user_id then
    raise exception 'Booking does not belong to user';
  end if;

  if v_booking.status not in ('PENDING', 'CONFIRMED') then
    raise exception 'This booking can no longer be cancelled';
  end if;

  if v_booking.payment_status = 'PAID' then
    raise exception 'Paid bookings must be cancelled through the refund flow';
  end if;

  if v_booking.parking_status = 'EXITED' then
    raise exception 'This booking can no longer be cancelled';
  end if;

  -- Unpaid cancellations keep the pre-existing rule: only before the scheduled
  -- start. Paid bookings use cancel_booking_and_create_refund() instead.
  if v_booking.start_time <= now() then
    raise exception 'This booking can no longer be cancelled';
  end if;

  perform pg_catalog.set_config(
    'smartpark.refund_operation_token',
    public.refund_operation_token(),
    true
  );

  update public.bookings
  set status = 'CANCELLED',
      updated_at = now()
  where id = _booking_id
  returning * into v_booking;

  perform pg_catalog.set_config('smartpark.refund_operation_token', '', true);

  return v_booking;
end $$;

revoke all on function public.cancel_booking_without_refund(uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.cancel_booking_without_refund(uuid, uuid, uuid, text)
  to service_role;

create or replace function public.cancel_booking_and_create_refund(
  _booking_id uuid,
  _user_id uuid,
  _requested_by uuid,
  _reason text default 'Customer cancelled booking',
  _idempotency_key text default null
) returns public.booking_refunds
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_booking public.bookings;
  v_quote record;
  v_existing public.booking_refunds;
  v_refund public.booking_refunds;
  v_attempt_no integer;
  v_reason text := nullif(btrim(_reason), '');
begin
  perform public.refund_assert_service_role();

  if _booking_id is null or _user_id is null or _requested_by is null then
    raise exception 'Booking, user and requester are required';
  end if;

  if _idempotency_key is null
     or btrim(_idempotency_key) = ''
     or char_length(btrim(_idempotency_key)) < 10 then
    raise exception 'A valid refund idempotency key is required';
  end if;

  select * into v_booking from public.bookings where id = _booking_id for update;
  if not found then
    raise exception 'Booking not found';
  end if;

  if v_booking.user_id <> _user_id then
    raise exception 'Booking does not belong to user';
  end if;

  if not (_requested_by = v_booking.user_id or public.has_role(_requested_by, 'admin')) then
    raise exception 'Not authorized to cancel this booking';
  end if;

  -- Idempotent replay: the same logical request returns the existing row.
  select * into v_existing
  from public.booking_refunds
  where idempotency_key = btrim(_idempotency_key);

  if found then
    if v_existing.booking_id <> _booking_id then
      raise exception 'Refund idempotency key belongs to a different booking';
    end if;
    return v_existing;
  end if;

  if v_booking.status not in ('PENDING', 'CONFIRMED') then
    raise exception 'This booking can no longer be cancelled';
  end if;

  if v_booking.parking_status = 'EXITED' then
    raise exception 'This booking can no longer be cancelled';
  end if;

  -- The confirmed policy is purely time-based from the authoritative session
  -- start, so an in-session or past-booking cancellation is still allowed
  -- through this trusted flow (50% after start). A vehicle already parked may
  -- also be cancelled; Guard exit remains available afterwards.

  if exists (
    select 1 from public.booking_refunds r
    where r.booking_id = _booking_id
      and r.status in ('PENDING', 'PROCESSING', 'PROCESSED')
  ) then
    raise exception 'A refund already exists for this booking';
  end if;

  select * into v_quote from public.booking_refund_quote(_booking_id);

  if v_quote.refund_amount_paise is null or v_quote.refund_amount_paise <= 0 then
    raise exception 'There is no refundable amount for this booking';
  end if;

  select coalesce(max(r.attempt_no), 0) + 1
  into v_attempt_no
  from public.booking_refunds r
  where r.booking_id = _booking_id;

  insert into public.booking_refunds (
    booking_id,
    payment_attempt_id,
    razorpay_order_id,
    razorpay_payment_id,
    amount_paise,
    refund_percentage,
    reason,
    status,
    requested_by,
    idempotency_key,
    attempt_no,
    created_at,
    updated_at
  ) values (
    _booking_id,
    (
      select pa.id
      from public.payment_attempts pa
      where pa.booking_id = _booking_id
        and pa.status = 'ATTACHED'
      order by pa.created_at desc
      limit 1
    ),
    v_booking.razorpay_order_id,
    v_booking.razorpay_payment_id,
    v_quote.refund_amount_paise,
    v_quote.refund_percentage,
    coalesce(v_reason, 'Customer cancelled booking'),
    'PENDING',
    _requested_by,
    btrim(_idempotency_key),
    v_attempt_no,
    now(),
    now()
  ) returning * into v_refund;

  insert into public.booking_refund_events (
    refund_id, event_type, status, source, actor_id, razorpay_refund_id, amount_paise, detail
  ) values (
    v_refund.id,
    'REFUND_REQUESTED',
    'PENDING',
    'CUSTOMER',
    _requested_by,
    null,
    v_refund.amount_paise,
    jsonb_build_object(
      'percentage', v_refund.refund_percentage,
      'session_started', v_quote.session_started,
      'session_started_at', v_quote.session_started_at,
      'booking_status_before', v_booking.status
    )
  );

  perform pg_catalog.set_config(
    'smartpark.refund_operation_token',
    public.refund_operation_token(),
    true
  );

  update public.bookings
  set status = 'CANCELLED',
      updated_at = now()
  where id = _booking_id;

  perform pg_catalog.set_config('smartpark.refund_operation_token', '', true);

  return v_refund;
end $$;

revoke all on function public.cancel_booking_and_create_refund(uuid, uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.cancel_booking_and_create_refund(uuid, uuid, uuid, text, text)
  to service_role;

create or replace function public.create_booking_refund_retry(
  _refund_id uuid,
  _requested_by uuid,
  _idempotency_key text
) returns public.booking_refunds
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_previous public.booking_refunds;
  v_booking public.bookings;
  v_existing public.booking_refunds;
  v_refund public.booking_refunds;
  v_attempt_no integer;
begin
  perform public.refund_assert_service_role();

  if _refund_id is null or _requested_by is null then
    raise exception 'Refund and requester are required';
  end if;

  if _idempotency_key is null
     or btrim(_idempotency_key) = ''
     or char_length(btrim(_idempotency_key)) < 10 then
    raise exception 'A valid refund idempotency key is required';
  end if;

  select * into v_existing
  from public.booking_refunds
  where idempotency_key = btrim(_idempotency_key);

  if found then
    return v_existing;
  end if;

  select * into v_previous
  from public.booking_refunds
  where id = _refund_id
  for update;

  if not found then
    raise exception 'Refund not found';
  end if;

  select * into v_booking
  from public.bookings
  where id = v_previous.booking_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  if not (_requested_by = v_booking.user_id or public.has_role(_requested_by, 'admin')) then
    raise exception 'Not authorized to retry this refund';
  end if;

  if v_previous.status <> 'FAILED' then
    if v_previous.status = 'PROCESSED' then
      return v_previous;
    end if;
    raise exception 'Only a failed refund can be retried';
  end if;

  if v_previous.reconciliation_required then
    raise exception 'This refund must be reconciled before it can be retried';
  end if;

  if v_booking.status <> 'CANCELLED' then
    raise exception 'Booking is not cancelled';
  end if;

  if v_booking.payment_status <> 'PAID'
     or v_booking.razorpay_payment_id is null
     or coalesce(v_booking.amount_paid_paise, 0) <= 0 then
    raise exception 'Booking has no captured payment to refund';
  end if;

  if v_booking.razorpay_payment_id is distinct from v_previous.razorpay_payment_id then
    raise exception 'Refund payment does not match the captured payment';
  end if;

  if exists (
    select 1 from public.booking_refunds r
    where r.booking_id = v_booking.id
      and r.status in ('PENDING', 'PROCESSING', 'PROCESSED')
  ) then
    raise exception 'A refund is already pending or processed for this booking';
  end if;

  -- Retry the same server-calculated amount that was promised by the original
  -- attempt. The browser never supplies it, and the insert trigger still
  -- enforces amount <= captured and cumulative <= captured. Do not recompute
  -- the percentage here: a failed pre-start refund keeps its 100% promise even
  -- if the retry happens after the session start.
  if v_previous.amount_paise is null
     or v_previous.amount_paise <= 0
     or v_previous.amount_paise > v_booking.amount_paid_paise then
    raise exception 'Previous refund amount is no longer valid';
  end if;

  if v_previous.refund_percentage is null
     or v_previous.refund_percentage not between 1 and 100 then
    raise exception 'Previous refund percentage is no longer valid';
  end if;

  select coalesce(max(r.attempt_no), 0) + 1
  into v_attempt_no
  from public.booking_refunds r
  where r.booking_id = v_booking.id;

  insert into public.booking_refunds (
    booking_id,
    payment_attempt_id,
    razorpay_order_id,
    razorpay_payment_id,
    amount_paise,
    refund_percentage,
    reason,
    status,
    requested_by,
    idempotency_key,
    attempt_no,
    created_at,
    updated_at
  ) values (
    v_booking.id,
    v_previous.payment_attempt_id,
    v_booking.razorpay_order_id,
    v_booking.razorpay_payment_id,
    v_previous.amount_paise,
    v_previous.refund_percentage,
    v_previous.reason,
    'PENDING',
    _requested_by,
    btrim(_idempotency_key),
    v_attempt_no,
    now(),
    now()
  ) returning * into v_refund;

  insert into public.booking_refund_events (
    refund_id, event_type, status, source, actor_id, amount_paise, detail
  ) values (
    v_refund.id,
    'REFUND_RETRY_REQUESTED',
    'PENDING',
    case when public.has_role(_requested_by, 'admin') then 'ADMIN' else 'CUSTOMER' end,
    _requested_by,
    v_refund.amount_paise,
    jsonb_build_object('previous_refund_id', v_previous.id)
  );

  return v_refund;
end $$;

revoke all on function public.create_booking_refund_retry(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.create_booking_refund_retry(uuid, uuid, text)
  to service_role;

create or replace function public.record_booking_refund_razorpay(
  _refund_id uuid,
  _razorpay_refund_id text,
  _status public.refund_status,
  _response jsonb default null
) returns public.booking_refunds
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_refund public.booking_refunds;
  v_booking public.bookings;
  v_processed_total bigint;
begin
  perform public.refund_assert_service_role();

  if _refund_id is null
     or _razorpay_refund_id is null
     or btrim(_razorpay_refund_id) = '' then
    raise exception 'Refund and Razorpay refund id are required';
  end if;

  if _status not in ('PROCESSING', 'PROCESSED', 'FAILED') then
    raise exception 'Invalid refund creation status';
  end if;

  select * into v_refund
  from public.booking_refunds
  where id = _refund_id
  for update;

  if not found then
    raise exception 'Refund not found';
  end if;

  if v_refund.razorpay_refund_id is not null
     and v_refund.razorpay_refund_id <> btrim(_razorpay_refund_id) then
    raise exception 'Refund is already bound to a different Razorpay refund';
  end if;

  if v_refund.status = 'PROCESSED' then
    return v_refund;
  end if;

  update public.booking_refunds
  set razorpay_refund_id = btrim(_razorpay_refund_id),
      status = _status,
      processed_at = case when _status = 'PROCESSED' then coalesce(processed_at, now()) else processed_at end,
      failed_at = case when _status = 'FAILED' then coalesce(failed_at, now()) else failed_at end,
      reconciliation_required = false,
      reconciliation_requested_at = null,
      reconciled_at = case when _status = 'PROCESSED' then now() else reconciled_at end,
      updated_at = now()
  where id = _refund_id
  returning * into v_refund;

  if _status = 'PROCESSED' then
    select * into v_booking
    from public.bookings
    where id = v_refund.booking_id
    for update;

    if found then
      select coalesce(sum(r.amount_paise), 0)
      into v_processed_total
      from public.booking_refunds r
      where r.booking_id = v_refund.booking_id
        and r.status = 'PROCESSED';

      if v_processed_total >= coalesce(v_booking.amount_paid_paise, 0)
         and v_booking.payment_status = 'PAID' then
        perform pg_catalog.set_config(
          'smartpark.refund_operation_token',
          public.refund_operation_token(),
          true
        );

        update public.bookings
        set payment_status = 'REFUNDED',
            updated_at = now()
        where id = v_booking.id;

        perform pg_catalog.set_config('smartpark.refund_operation_token', '', true);
      end if;
    end if;
  end if;

  insert into public.booking_refund_events (
    refund_id, event_type, status, source, razorpay_refund_id, amount_paise, detail
  ) values (
    v_refund.id,
    'RAZORPAY_REFUND_RECORDED',
    _status,
    'SYSTEM',
    v_refund.razorpay_refund_id,
    v_refund.amount_paise,
    _response
  );

  return v_refund;
end $$;

revoke all on function public.record_booking_refund_razorpay(uuid, text, public.refund_status, jsonb)
  from public, anon, authenticated;
grant execute on function public.record_booking_refund_razorpay(uuid, text, public.refund_status, jsonb)
  to service_role;

create or replace function public.apply_booking_refund_status(
  _razorpay_refund_id text,
  _status public.refund_status,
  _amount_paise bigint default null,
  _failure_code text default null,
  _failure_reason text default null,
  _source text default 'WEBHOOK',
  _event_id text default null,
  _payload jsonb default null
) returns public.booking_refunds
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_refund public.booking_refunds;
  v_booking public.bookings;
  v_processed_total bigint;
begin
  perform public.refund_assert_service_role();

  if _razorpay_refund_id is null or btrim(_razorpay_refund_id) = '' then
    raise exception 'Razorpay refund id is required';
  end if;

  if _status is null then
    raise exception 'Refund status is required';
  end if;

  select * into v_refund
  from public.booking_refunds
  where razorpay_refund_id = btrim(_razorpay_refund_id)
  for update;

  if not found then
    raise exception 'Refund not found for Razorpay refund id';
  end if;

  -- Never let a late/out-of-order event downgrade a terminal success.
  if v_refund.status = 'PROCESSED' and _status <> 'PROCESSED' then
    insert into public.booking_refund_events (
      refund_id, event_type, status, source, event_id, razorpay_refund_id, amount_paise, detail
    ) values (
      v_refund.id,
      'STALE_RAZORPAY_EVENT_IGNORED',
      _status,
      coalesce(nullif(btrim(_source), ''), 'WEBHOOK'),
      nullif(btrim(_event_id), ''),
      v_refund.razorpay_refund_id,
      _amount_paise,
      _payload
    );
    return v_refund;
  end if;

  -- A failed refund can still be reported processed by Razorpay later, but a
  -- failed event must never pull a processed refund back to failed. A pending
  -- event must not overwrite a failed refund either.
  if v_refund.status = 'FAILED' and _status in ('PENDING', 'PROCESSING') then
    return v_refund;
  end if;

  if _status = 'PROCESSED'
     and _amount_paise is not null
     and _amount_paise <> v_refund.amount_paise then
    raise exception 'Razorpay refund amount does not match the recorded refund';
  end if;

  update public.booking_refunds
  set status = _status,
      processed_at = case when _status = 'PROCESSED' then coalesce(processed_at, now()) else processed_at end,
      failed_at = case when _status = 'FAILED' then coalesce(failed_at, now()) else failed_at end,
      failure_code = case
        when _status = 'FAILED' then nullif(btrim(_failure_code), '')
        when _status = 'PROCESSED' then null
        else failure_code
      end,
      failure_reason = case
        when _status = 'FAILED' then left(nullif(btrim(_failure_reason), ''), 500)
        when _status = 'PROCESSED' then null
        else failure_reason
      end,
      reconciliation_required = case
        when _status in ('PROCESSED', 'FAILED') then false
        else reconciliation_required
      end,
      reconciliation_requested_at = case
        when _status in ('PROCESSED', 'FAILED') then null
        else reconciliation_requested_at
      end,
      reconciled_at = case when _status in ('PROCESSED', 'FAILED') then now() else reconciled_at end,
      updated_at = now()
  where id = v_refund.id
  returning * into v_refund;

  if _status = 'PROCESSED' then
    select * into v_booking
    from public.bookings
    where id = v_refund.booking_id
    for update;

    if found then
      select coalesce(sum(r.amount_paise), 0)
      into v_processed_total
      from public.booking_refunds r
      where r.booking_id = v_refund.booking_id
        and r.status = 'PROCESSED';

      if v_processed_total >= coalesce(v_booking.amount_paid_paise, 0)
         and v_booking.payment_status = 'PAID' then
        perform pg_catalog.set_config(
          'smartpark.refund_operation_token',
          public.refund_operation_token(),
          true
        );

        update public.bookings
        set payment_status = 'REFUNDED',
            updated_at = now()
        where id = v_booking.id;

        perform pg_catalog.set_config('smartpark.refund_operation_token', '', true);
      end if;
    end if;
  end if;

  insert into public.booking_refund_events (
    refund_id, event_type, status, source, event_id, razorpay_refund_id, amount_paise, detail
  ) values (
    v_refund.id,
    'RAZORPAY_REFUND_STATUS',
    _status,
    coalesce(nullif(btrim(_source), ''), 'WEBHOOK'),
    nullif(btrim(_event_id), ''),
    v_refund.razorpay_refund_id,
    _amount_paise,
    _payload
  );

  return v_refund;
end $$;

revoke all on function public.apply_booking_refund_status(text, public.refund_status, bigint, text, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.apply_booking_refund_status(text, public.refund_status, bigint, text, text, text, text, jsonb)
  to service_role;

create or replace function public.mark_booking_refund_failed_safe(
  _refund_id uuid,
  _failure_code text,
  _failure_reason text
) returns public.booking_refunds
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_refund public.booking_refunds;
begin
  perform public.refund_assert_service_role();

  select * into v_refund
  from public.booking_refunds
  where id = _refund_id
  for update;

  if not found then
    raise exception 'Refund not found';
  end if;

  if v_refund.status not in ('PENDING', 'PROCESSING') then
    return v_refund;
  end if;

  -- Safe failure is only allowed when no Razorpay refund id is known. An
  -- ambiguous create must use mark_booking_refund_reconciliation_required().
  if v_refund.razorpay_refund_id is not null then
    raise exception 'Cannot mark a refund failed safely after a Razorpay refund id is known';
  end if;

  update public.booking_refunds
  set status = 'FAILED',
      failed_at = coalesce(failed_at, now()),
      failure_code = nullif(btrim(_failure_code), ''),
      failure_reason = left(nullif(btrim(_failure_reason), ''), 500),
      updated_at = now()
  where id = _refund_id
  returning * into v_refund;

  insert into public.booking_refund_events (
    refund_id, event_type, status, source, amount_paise, detail
  ) values (
    v_refund.id,
    'RAZORPAY_REFUND_CREATE_FAILED',
    'FAILED',
    'SYSTEM',
    v_refund.amount_paise,
    jsonb_build_object('failure_code', v_refund.failure_code)
  );

  return v_refund;
end $$;

revoke all on function public.mark_booking_refund_failed_safe(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.mark_booking_refund_failed_safe(uuid, text, text)
  to service_role;

create or replace function public.mark_booking_refund_reconciliation_required(
  _refund_id uuid,
  _failure_code text,
  _failure_reason text
) returns public.booking_refunds
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_refund public.booking_refunds;
begin
  perform public.refund_assert_service_role();

  select * into v_refund
  from public.booking_refunds
  where id = _refund_id
  for update;

  if not found then
    raise exception 'Refund not found';
  end if;

  if v_refund.status in ('PROCESSED', 'FAILED') then
    return v_refund;
  end if;

  update public.booking_refunds
  set status = 'PROCESSING',
      failure_code = nullif(btrim(_failure_code), ''),
      failure_reason = left(nullif(btrim(_failure_reason), ''), 500),
      reconciliation_required = true,
      reconciliation_requested_at = coalesce(reconciliation_requested_at, now()),
      updated_at = now()
  where id = _refund_id
  returning * into v_refund;

  insert into public.booking_refund_events (
    refund_id, event_type, status, source, amount_paise, detail
  ) values (
    v_refund.id,
    'RAZORPAY_REFUND_RECONCILIATION_REQUIRED',
    'PROCESSING',
    'SYSTEM',
    v_refund.amount_paise,
    jsonb_build_object('failure_code', v_refund.failure_code)
  );

  return v_refund;
end $$;

revoke all on function public.mark_booking_refund_reconciliation_required(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.mark_booking_refund_reconciliation_required(uuid, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 9. Admin reads
-- ---------------------------------------------------------------------------

create or replace function public.admin_list_booking_refunds(
  _status text default null,
  _search text default null,
  _limit integer default 100
) returns table (
  refund_id uuid,
  booking_id uuid,
  booking_reference text,
  customer_name text,
  listing_title text,
  razorpay_order_id text,
  razorpay_payment_id text,
  razorpay_refund_id text,
  amount_paise bigint,
  refund_percentage smallint,
  reason text,
  status public.refund_status,
  requested_by uuid,
  requested_by_name text,
  requested_at timestamptz,
  processed_at timestamptz,
  failed_at timestamptz,
  failure_code text,
  failure_reason text,
  reconciliation_required boolean,
  attempt_no integer,
  booking_status public.booking_status,
  payment_status public.payment_status,
  amount_paid_paise bigint,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_search text := nullif(btrim(_search), '');
  v_status public.refund_status;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then
    raise exception 'Admin access required';
  end if;

  if _status is not null and btrim(_status) <> '' then
    begin
      v_status := btrim(_status)::public.refund_status;
    exception
      when invalid_text_representation then
        raise exception 'Invalid refund status filter';
    end;
  end if;

  return query
  select
    r.id,
    r.booking_id,
    upper(substr(replace(r.booking_id::text, '-', ''), 1, 8)),
    coalesce(nullif(btrim(p.full_name), ''), 'Customer'),
    l.title,
    r.razorpay_order_id,
    r.razorpay_payment_id,
    r.razorpay_refund_id,
    r.amount_paise,
    r.refund_percentage,
    r.reason,
    r.status,
    r.requested_by,
    coalesce(nullif(btrim(rp.full_name), ''), 'User'),
    r.requested_at,
    r.processed_at,
    r.failed_at,
    r.failure_code,
    r.failure_reason,
    r.reconciliation_required,
    r.attempt_no,
    b.status,
    b.payment_status,
    b.amount_paid_paise,
    r.updated_at
  from public.booking_refunds r
  join public.bookings b on b.id = r.booking_id
  join public.parking_spaces s on s.id = b.space_id
  join public.parking_listings l on l.id = s.listing_id
  join public.profiles p on p.id = b.user_id
  join public.profiles rp on rp.id = r.requested_by
  where (v_status is null or r.status = v_status)
    and (
      v_search is null
      or r.id::text ilike '%' || v_search || '%'
      or r.booking_id::text ilike '%' || v_search || '%'
      or coalesce(r.razorpay_payment_id, '') ilike '%' || v_search || '%'
      or coalesce(r.razorpay_refund_id, '') ilike '%' || v_search || '%'
      or coalesce(p.full_name, '') ilike '%' || v_search || '%'
      or coalesce(l.title, '') ilike '%' || v_search || '%'
    )
  order by r.requested_at desc
  limit greatest(1, least(coalesce(_limit, 100), 500));
end $$;

revoke all on function public.admin_list_booking_refunds(text, text, integer)
  from public, anon, authenticated;
grant execute on function public.admin_list_booking_refunds(text, text, integer)
  to authenticated;

create or replace function public.admin_booking_refund_events(_refund_id uuid)
returns table (
  event_id uuid,
  refund_id uuid,
  event_type text,
  status public.refund_status,
  source text,
  actor_id uuid,
  actor_name text,
  razorpay_event_id text,
  razorpay_refund_id text,
  amount_paise bigint,
  detail jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then
    raise exception 'Admin access required';
  end if;

  return query
  select
    e.id,
    e.refund_id,
    e.event_type,
    e.status,
    e.source,
    e.actor_id,
    nullif(btrim(p.full_name), ''),
    e.event_id,
    e.razorpay_refund_id,
    e.amount_paise,
    e.detail,
    e.created_at
  from public.booking_refund_events e
  left join public.profiles p on p.id = e.actor_id
  where e.refund_id = _refund_id
  order by e.created_at asc, e.id asc;
end $$;

revoke all on function public.admin_booking_refund_events(uuid)
  from public, anon, authenticated;
grant execute on function public.admin_booking_refund_events(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Replace validate_booking()
-- ---------------------------------------------------------------------------
-- Changes vs 0010:
--   * A trusted refund context may only move status to CANCELLED and/or
--     payment_status to REFUNDED. Financial, identity and schedule fields stay
--     protected.
--   * Direct paid cancellations (customer or admin) are rejected so a booking
--     cannot be cancelled without a refund record.
--   * Unpaid cancellations stay allowed before the end time. After start is
--     allowed for the refund flow only.

create or replace function public.validate_booking()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  l record;
  hrs numeric;
  v_rent_paise bigint;
  v_fee_paise bigint;
begin
  if tg_op = 'UPDATE' then
    if public.is_trusted_payment_context() then
      new.updated_at := now();
      return new;
    end if;

    if public.is_trusted_refund_context() then
      if new.status is distinct from old.status and new.status <> 'CANCELLED' then
        raise exception 'Refund operations cannot change booking status';
      end if;
      if new.payment_status is distinct from old.payment_status
         and new.payment_status <> 'REFUNDED' then
        raise exception 'Refund operations cannot change payment status';
      end if;

      if new.start_time is distinct from old.start_time
         or new.end_time is distinct from old.end_time
         or new.space_id is distinct from old.space_id
         or new.user_id is distinct from old.user_id
         or new.vehicle_registration is distinct from old.vehicle_registration
         or new.total_price is distinct from old.total_price
         or new.rent_amount_paise is distinct from old.rent_amount_paise
         or new.platform_fee_paise is distinct from old.platform_fee_paise
         or new.total_payable_paise is distinct from old.total_payable_paise
         or new.razorpay_order_id is distinct from old.razorpay_order_id
         or new.razorpay_payment_id is distinct from old.razorpay_payment_id
         or new.amount_paid_paise is distinct from old.amount_paid_paise
         or new.paid_at is distinct from old.paid_at
         or new.payment_expires_at is distinct from old.payment_expires_at
         or new.qr_token_hash is distinct from old.qr_token_hash
         or new.qr_token_created_at is distinct from old.qr_token_created_at
         or new.parking_status is distinct from old.parking_status
         or new.entry_verified_at is distinct from old.entry_verified_at
         or new.exit_verified_at is distinct from old.exit_verified_at
         or new.entry_verified_by is distinct from old.entry_verified_by
         or new.exit_verified_by is distinct from old.exit_verified_by then
        raise exception 'Refund operations cannot change booking details';
      end if;

      new.updated_at := now();
      return new;
    end if;

    if public.is_trusted_verification_context() then
      -- Guard RPCs may only change parking/entry/exit/QR state.
      if new.start_time is distinct from old.start_time
         or new.end_time is distinct from old.end_time
         or new.space_id is distinct from old.space_id
         or new.user_id is distinct from old.user_id
         or new.status is distinct from old.status
         or new.payment_status is distinct from old.payment_status
         or new.vehicle_registration is distinct from old.vehicle_registration
         or new.total_price is distinct from old.total_price
         or new.rent_amount_paise is distinct from old.rent_amount_paise
         or new.platform_fee_paise is distinct from old.platform_fee_paise
         or new.total_payable_paise is distinct from old.total_payable_paise
         or new.razorpay_order_id is distinct from old.razorpay_order_id
         or new.razorpay_payment_id is distinct from old.razorpay_payment_id
         or new.amount_paid_paise is distinct from old.amount_paid_paise
         or new.paid_at is distinct from old.paid_at
         or new.payment_expires_at is distinct from old.payment_expires_at then
        raise exception 'Guard verification cannot change booking details';
      end if;

      new.updated_at := now();
      return new;
    end if;

    if public.has_role(auth.uid(), 'admin') then
      if new.payment_status is distinct from old.payment_status
         or new.razorpay_order_id is distinct from old.razorpay_order_id
         or new.razorpay_payment_id is distinct from old.razorpay_payment_id
         or new.amount_paid_paise is distinct from old.amount_paid_paise
         or new.paid_at is distinct from old.paid_at
         or new.payment_expires_at is distinct from old.payment_expires_at
         or new.rent_amount_paise is distinct from old.rent_amount_paise
         or new.platform_fee_paise is distinct from old.platform_fee_paise
         or new.total_payable_paise is distinct from old.total_payable_paise
         or new.vehicle_registration is distinct from old.vehicle_registration
         or new.qr_token_hash is distinct from old.qr_token_hash
         or new.qr_token_created_at is distinct from old.qr_token_created_at
         or new.parking_status is distinct from old.parking_status
         or new.entry_verified_at is distinct from old.entry_verified_at
         or new.exit_verified_at is distinct from old.exit_verified_at
         or new.entry_verified_by is distinct from old.entry_verified_by
         or new.exit_verified_by is distinct from old.exit_verified_by then
        raise exception 'Payment and verification details cannot be edited directly';
      end if;

      if new.status is distinct from old.status
         and new.status = 'CANCELLED'
         and old.payment_status = 'PAID' then
        raise exception 'Paid bookings must be cancelled through the refund flow';
      end if;

      new.updated_at := now();
      return new;
    end if;

    if new.status <> 'CANCELLED'
       or old.status not in ('PENDING', 'CONFIRMED')
       or old.parking_status = 'EXITED'
       or old.start_time <= now() then
      raise exception 'This booking can no longer be cancelled';
    end if;

    if old.payment_status = 'PAID' then
      raise exception 'Paid bookings must be cancelled through the refund flow';
    end if;

    if new.start_time <> old.start_time
       or new.end_time <> old.end_time
       or new.space_id <> old.space_id
       or new.total_price <> old.total_price
       or new.rent_amount_paise <> old.rent_amount_paise
       or new.platform_fee_paise <> old.platform_fee_paise
       or new.total_payable_paise <> old.total_payable_paise
       or new.vehicle_registration is distinct from old.vehicle_registration
       or new.qr_token_hash is distinct from old.qr_token_hash
       or new.qr_token_created_at is distinct from old.qr_token_created_at
       or new.parking_status is distinct from old.parking_status
       or new.entry_verified_at is distinct from old.entry_verified_at
       or new.exit_verified_at is distinct from old.exit_verified_at
       or new.entry_verified_by is distinct from old.entry_verified_by
       or new.exit_verified_by is distinct from old.exit_verified_by then
      raise exception 'Bookings cannot be edited';
    end if;

    if new.payment_status is distinct from old.payment_status
       or new.razorpay_order_id is distinct from old.razorpay_order_id
       or new.razorpay_payment_id is distinct from old.razorpay_payment_id
       or new.amount_paid_paise is distinct from old.amount_paid_paise
       or new.paid_at is distinct from old.paid_at
       or new.payment_expires_at is distinct from old.payment_expires_at then
      raise exception 'Payment details cannot be edited';
    end if;

    new.updated_at := now();
    return new;
  end if;

  -- INSERT
  new.vehicle_registration := upper(btrim(coalesce(new.vehicle_registration, '')));

  if new.vehicle_registration !~ '^[A-Z0-9]{6,15}$' then
    raise exception 'Enter a valid vehicle registration number';
  end if;

  if new.start_time < now() - interval '5 minutes' then
    raise exception 'Start time must be in the future';
  end if;

  select pl.* into l
  from public.parking_spaces s
  join public.parking_listings pl on pl.id = s.listing_id
  where s.id = new.space_id and s.status = 'ACTIVE';

  if not found or l.status <> 'APPROVED' then
    raise exception 'This parking space is not available';
  end if;

  perform pg_advisory_xact_lock(hashtext(new.space_id::text));

  if exists (
    select 1
    from public.bookings b
    where b.space_id = new.space_id
      and (
        b.status = 'CONFIRMED'
        or (
          b.status = 'PENDING'
          and (b.payment_expires_at is null or b.payment_expires_at > now())
        )
      )
      and b.start_time < new.end_time
      and b.end_time > new.start_time
  ) then
    raise exception 'This space is already booked for the selected time';
  end if;

  hrs := extract(epoch from (new.end_time - new.start_time)) / 3600.0;
  new.total_price := round(l.price * case l.price_unit
    when 'HOUR' then ceil(hrs)
    when 'DAY' then ceil(hrs / 24.0)
    else ceil(hrs / (24.0 * 30))
  end, 2);

  v_rent_paise := round(new.total_price * 100)::bigint;
  v_fee_paise := round(new.total_price * 10)::bigint; -- 10% platform fee
  new.rent_amount_paise := v_rent_paise;
  new.platform_fee_paise := v_fee_paise;
  new.total_payable_paise := v_rent_paise + v_fee_paise;

  new.status := 'PENDING';
  new.payment_status := 'REQUIRES_PAYMENT';
  new.razorpay_order_id := null;
  new.razorpay_payment_id := null;
  new.amount_paid_paise := null;
  new.paid_at := null;
  new.payment_expires_at := now() + interval '15 minutes';

  new.qr_token_hash := null;
  new.qr_token_created_at := null;
  new.parking_status := 'NOT_ENTERED';
  new.entry_verified_at := null;
  new.exit_verified_at := null;
  new.entry_verified_by := null;
  new.exit_verified_by := null;

  new.updated_at := now();
  new.user_id := auth.uid();

  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 11. Guard compatibility for cancelled but parked vehicles
-- ---------------------------------------------------------------------------
-- A post-start cancellation keeps the vehicle inside the facility. The Guard
-- must still be able to scan the same customer QR and record exit.

create or replace function public.get_booking_qr_token(_booking_id uuid)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_booking public.bookings%rowtype;
  v_token text;
  v_hash text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_booking
  from public.bookings
  where id = _booking_id and user_id = auth.uid();

  if not found then
    raise exception 'Booking not found';
  end if;

  if v_booking.payment_status <> 'PAID' then
    raise exception 'This booking has not been paid and confirmed';
  end if;

  if v_booking.parking_status = 'PARKED' then
    -- The vehicle is inside. The QR remains valid for exit even if the booking
    -- was cancelled after entry.
    null;
  elsif v_booking.status = 'CANCELLED' or v_booking.status = 'COMPLETED' then
    raise exception 'This booking is not valid for entry';
  elsif v_booking.status <> 'CONFIRMED' then
    raise exception 'This booking has not been paid and confirmed';
  elsif v_booking.end_time <= now() then
    raise exception 'This booking has expired';
  end if;

  v_token := public.booking_qr_payload(_booking_id);
  v_hash := encode(digest(v_token, 'sha256'), 'hex');

  if v_booking.qr_token_hash is distinct from v_hash then
    perform pg_catalog.set_config(
      'smartpark.verification_operation_token',
      public.verification_operation_token(),
      true
    );

    update public.bookings
    set qr_token_hash = v_hash,
        qr_token_created_at = coalesce(qr_token_created_at, now()),
        updated_at = now()
    where id = _booking_id;

    perform pg_catalog.set_config('smartpark.verification_operation_token', '', true);
  end if;

  return v_token;
end $$;

revoke all on function public.get_booking_qr_token(uuid) from public, anon, authenticated;
grant execute on function public.get_booking_qr_token(uuid) to authenticated;

create or replace function public.inspect_booking_qr(_token text)
returns table (
  booking_id uuid,
  booking_reference text,
  customer_name text,
  vehicle_registration text,
  listing_title text,
  listing_address text,
  listing_city text,
  space_number text,
  start_time timestamptz,
  end_time timestamptz,
  payment_status public.payment_status,
  booking_status public.booking_status,
  parking_status public.parking_status,
  entry_verified_at timestamptz,
  exit_verified_at timestamptz,
  action text,
  message text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_booking public.bookings%rowtype;
  v_action text;
  v_message text;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'guard') then
    raise exception 'Guard access required';
  end if;

  v_id := public.resolve_booking_qr(_token);

  select * into v_booking from public.bookings where id = v_id;
  if not found then
    raise exception 'Booking not found';
  end if;

  if v_booking.parking_status = 'PARKED' then
    -- Always allow exit for a vehicle already inside, even if the booking was
    -- cancelled after entry.
    v_action := 'EXIT';
    v_message := 'Vehicle is currently parked. Record exit.';
  elsif v_booking.status = 'CANCELLED' then
    v_action := null;
    v_message := 'Booking was cancelled. Entry is not allowed.';
  elsif v_booking.status <> 'CONFIRMED' or v_booking.payment_status <> 'PAID' then
    v_action := null;
    v_message := 'Booking is not paid and confirmed. Entry is not allowed.';
  elsif v_booking.parking_status = 'EXITED' then
    v_action := null;
    v_message := 'Entry and exit are already recorded for this booking.';
  elsif v_booking.entry_verified_at is not null then
    v_action := null;
    v_message := 'Entry is already recorded for this booking.';
  elsif now() > v_booking.end_time then
    v_action := null;
    v_message := 'This booking has expired and no entry was recorded.';
  elsif now() < v_booking.start_time - interval '30 minutes' then
    v_action := null;
    v_message := 'Entry opens 30 minutes before the booking starts.';
  else
    v_action := 'ENTRY';
    v_message := 'Ready to record entry.';
  end if;

  return query select * from public.booking_qr_details(v_id, v_action, v_message);
end $$;

revoke all on function public.inspect_booking_qr(text) from public, anon, authenticated;
grant execute on function public.inspect_booking_qr(text) to authenticated;

create or replace function public.verify_booking_qr(_token text, _action text)
returns table (
  booking_id uuid,
  booking_reference text,
  customer_name text,
  vehicle_registration text,
  listing_title text,
  listing_address text,
  listing_city text,
  space_number text,
  start_time timestamptz,
  end_time timestamptz,
  payment_status public.payment_status,
  booking_status public.booking_status,
  parking_status public.parking_status,
  entry_verified_at timestamptz,
  exit_verified_at timestamptz,
  action text,
  message text
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid;
  v_booking public.bookings%rowtype;
  v_action text := upper(btrim(coalesce(_action, '')));
  v_message text;
  v_hash text;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'guard') then
    raise exception 'Guard access required';
  end if;

  if v_action not in ('ENTRY', 'EXIT') then
    raise exception 'Invalid guard action';
  end if;

  v_id := public.resolve_booking_qr(_token);

  select * into v_booking
  from public.bookings
  where id = v_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  v_hash := encode(digest(btrim(_token), 'sha256'), 'hex');

  -- Re-check against the freshly locked row to close the window between
  -- resolve_booking_qr() and the row lock, and to reject a NULL stored hash.
  if v_booking.qr_token_hash is null or v_booking.qr_token_hash <> v_hash then
    raise exception 'This booking QR code is no longer valid';
  end if;

  if v_action = 'ENTRY' then
    if v_booking.status <> 'CONFIRMED' or v_booking.payment_status <> 'PAID' then
      raise exception 'Booking is not paid and confirmed';
    end if;

    if v_booking.parking_status <> 'NOT_ENTERED' or v_booking.entry_verified_at is not null then
      raise exception 'Entry has already been recorded for this booking';
    end if;

    if now() > v_booking.end_time then
      raise exception 'This booking has expired and entry is no longer allowed';
    end if;

    if now() < v_booking.start_time - interval '30 minutes' then
      raise exception 'Entry is not open yet for this booking';
    end if;

    perform pg_catalog.set_config(
      'smartpark.verification_operation_token',
      public.verification_operation_token(),
      true
    );

    update public.bookings
    set parking_status = 'PARKED',
        entry_verified_at = now(),
        entry_verified_by = auth.uid(),
        qr_token_hash = coalesce(qr_token_hash, v_hash),
        qr_token_created_at = coalesce(qr_token_created_at, now()),
        updated_at = now()
    where id = v_id;

    perform pg_catalog.set_config('smartpark.verification_operation_token', '', true);

    v_message := 'Entry recorded successfully.';
  else
    if v_booking.payment_status <> 'PAID' then
      raise exception 'Booking payment was not captured';
    end if;

    if v_booking.parking_status = 'EXITED' or v_booking.exit_verified_at is not null then
      raise exception 'Exit has already been recorded for this booking';
    end if;

    if v_booking.parking_status <> 'PARKED' or v_booking.entry_verified_at is null then
      raise exception 'No entry has been recorded for this booking';
    end if;

    perform pg_catalog.set_config(
      'smartpark.verification_operation_token',
      public.verification_operation_token(),
      true
    );

    update public.bookings
    set parking_status = 'EXITED',
        exit_verified_at = now(),
        exit_verified_by = auth.uid(),
        updated_at = now()
    where id = v_id;

    perform pg_catalog.set_config('smartpark.verification_operation_token', '', true);

    v_message := 'Exit recorded successfully.';
  end if;

  return query select * from public.booking_qr_details(v_id, null, v_message);
end $$;

revoke all on function public.verify_booking_qr(text, text) from public, anon, authenticated;
grant execute on function public.verify_booking_qr(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 12. Owner activity with refund visibility
-- ---------------------------------------------------------------------------
-- The return type changes, so the old function must be dropped first.

drop function if exists public.owner_parking_activity(integer);

create or replace function public.owner_parking_activity(_limit integer default 200)
returns table (
  booking_id uuid,
  booking_reference text,
  customer_name text,
  vehicle_registration text,
  listing_id uuid,
  listing_title text,
  listing_address text,
  listing_city text,
  space_number text,
  start_time timestamptz,
  end_time timestamptz,
  booking_status public.booking_status,
  payment_status public.payment_status,
  parking_status public.parking_status,
  entry_verified_at timestamptz,
  exit_verified_at timestamptz,
  entry_guard_name text,
  exit_guard_name text,
  amount_paid_paise bigint,
  refund_amount_paise bigint,
  refund_percentage smallint,
  refund_status public.refund_status,
  refund_requested_at timestamptz,
  refund_processed_at timestamptz,
  refund_reference text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'owner') then
    raise exception 'Owner access required';
  end if;

  return query
  select
    b.id,
    upper(substr(replace(b.id::text, '-', ''), 1, 8)),
    coalesce(nullif(btrim(p.full_name), ''), 'Customer'),
    b.vehicle_registration,
    l.id,
    l.title,
    l.address,
    l.city,
    s.space_number,
    b.start_time,
    b.end_time,
    b.status,
    b.payment_status,
    b.parking_status,
    b.entry_verified_at,
    b.exit_verified_at,
    nullif(btrim(eg.full_name), ''),
    nullif(btrim(xg.full_name), ''),
    b.amount_paid_paise,
    r.amount_paise,
    r.refund_percentage,
    r.status,
    r.requested_at,
    r.processed_at,
    r.razorpay_refund_id,
    b.created_at,
    b.updated_at
  from public.bookings b
  join public.parking_spaces s on s.id = b.space_id
  join public.parking_listings l on l.id = s.listing_id
  join public.profiles p on p.id = b.user_id
  left join public.profiles eg on eg.id = b.entry_verified_by
  left join public.profiles xg on xg.id = b.exit_verified_by
  left join lateral (
    select br.*
    from public.booking_refunds br
    where br.booking_id = b.id
    order by br.attempt_no desc, br.created_at desc
    limit 1
  ) r on true
  where l.owner_id = auth.uid()
  order by coalesce(b.exit_verified_at, b.entry_verified_at, b.created_at) desc
  limit greatest(1, least(coalesce(_limit, 200), 500));
end $$;

revoke all on function public.owner_parking_activity(integer) from public, anon, authenticated;
grant execute on function public.owner_parking_activity(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 13. Documentation comments
-- ---------------------------------------------------------------------------

comment on column public.bookings.payment_status is
  'Payment state. Partial refunds keep PAID; REFUNDED is set only when processed refunds reach the captured amount.';
comment on function public.booking_refund_quote(uuid) is
  'Authoritative refund quote. 100% before the Guard entry/scheduled start cutoff, 50% after. Amounts are integer paise.';
comment on function public.cancel_booking_and_create_refund(uuid, uuid, uuid, text, text) is
  'Service-role-only atomic cancellation + refund record. Refund amount is always recomputed from the captured payment.';

-- ---------------------------------------------------------------------------
-- 14. Realtime (best effort)
-- ---------------------------------------------------------------------------
-- Customer booking lists poll/invalidate on booking changes. Refund rows are
-- picked up by the same refetch; adding them to realtime is optional.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.booking_refunds;
    exception
      when duplicate_object then null;
    end;
  end if;
end $$;

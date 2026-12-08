-- SmartPark Razorpay Phase 1: payment foundation (review only).
--
-- This migration adds database support for a future Razorpay integration. It
-- does not call Razorpay, add checkout UI, add a webhook route, schedule a job,
-- or change any application code.
--
-- Compatibility rules:
--   * Existing bookings keep their current booking status. They are backfilled
--     to payment_status = 'NOT_REQUIRED' and are never treated as payable.
--   * New bookings are created PENDING / REQUIRES_PAYMENT with a 15-minute
--     payment hold.
--   * Expired unpaid PENDING holds stop counting as bookings for availability.
--   * Only a verified service_role operation may confirm a payment.

create type public.payment_status as enum (
  'NOT_REQUIRED',
  'REQUIRES_PAYMENT',
  'PROCESSING',
  'PAID',
  'FAILED',
  'REFUNDED',
  'EXPIRED'
);

-- ---------------------------------------------------------------------------
-- 1. Booking payment columns
-- ---------------------------------------------------------------------------

alter table public.bookings
  add column payment_status public.payment_status not null default 'REQUIRES_PAYMENT',
  add column razorpay_order_id text,
  add column razorpay_payment_id text,
  add column amount_paid_paise bigint check (amount_paid_paise >= 0),
  add column paid_at timestamptz,
  add column payment_expires_at timestamptz,
  add column updated_at timestamptz not null default now();

-- New bookings start in the existing PENDING value; validate_booking() sets the
-- authoritative values on insert.
alter table public.bookings alter column status set default 'PENDING';

-- ---------------------------------------------------------------------------
-- 2. Private trusted-operation marker
-- ---------------------------------------------------------------------------
-- A random token is stored in a service-role-inaccessible table. The only way
-- to obtain it is through payment_operation_token(). confirm_booking_payment()
-- checks the real database role, sets this token as a transaction-local GUC,
-- and validate_booking() trusts an UPDATE only when the GUC matches the token.
-- A user-settable GUC by itself is therefore not a security bypass.

create table public.payment_operation_tokens (
  singleton boolean primary key default true check (singleton),
  token text not null
);

insert into public.payment_operation_tokens (singleton, token)
values (
  true,
  replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
);

alter table public.payment_operation_tokens enable row level security;
revoke all on public.payment_operation_tokens from public, anon, authenticated, service_role;

create or replace function public.payment_operation_token()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select token from public.payment_operation_tokens where singleton = true
$$;

revoke all on function public.payment_operation_token() from public, anon, authenticated;
grant execute on function public.payment_operation_token() to service_role;

create or replace function public.is_trusted_payment_context()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    pg_catalog.current_setting('smartpark.payment_operation_token', true)
      = public.payment_operation_token(),
    false
  )
$$;

revoke all on function public.is_trusted_payment_context() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. validate_booking()
-- ---------------------------------------------------------------------------
-- Preserves the original time, space/listing, price, advisory-lock and overlap
-- checks. Customer UPDATEs remain cancellation-only and now also reject any
-- attempt to change payment fields.

create or replace function public.validate_booking()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  l record;
  hrs numeric;
begin
  if tg_op = 'UPDATE' then
    -- Only the service-role payment path can produce this token. It is set
    -- inside confirm_booking_payment() after that function verifies the real
    -- database role.
    if public.is_trusted_payment_context() then
      new.updated_at := now();
      return new;
    end if;

    if not public.has_role(auth.uid(), 'admin') then
      if new.status <> 'CANCELLED'
         or old.status not in ('PENDING', 'CONFIRMED')
         or old.start_time <= now() then
        raise exception 'This booking can no longer be cancelled';
      end if;

      if new.start_time <> old.start_time
         or new.end_time <> old.end_time
         or new.space_id <> old.space_id
         or new.total_price <> old.total_price then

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
    end if;

    new.updated_at := now();
    return new;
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

  -- Expired unpaid PENDING holds are deliberately excluded so a lapsed
  -- payment cannot keep a space unavailable. A PENDING row with no expiry
  -- (legacy/manual data) keeps the original blocking behaviour.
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

  -- Client-supplied payment data is never accepted on a new booking.
  new.status := 'PENDING';
  new.payment_status := 'REQUIRES_PAYMENT';
  new.razorpay_order_id := null;
  new.razorpay_payment_id := null;
  new.amount_paid_paise := null;
  new.paid_at := null;
  new.payment_expires_at := now() + interval '15 minutes';
  new.updated_at := now();

  -- Preserved from the original trigger: customer-created bookings always
  -- belong to the authenticated caller.
  new.user_id := auth.uid();

  return new;
end $$;

-- Backfill existing rows using the trusted marker so the trigger permits the
-- update. Status, times, price and created_at are untouched.
do $$
begin
  perform pg_catalog.set_config(
    'smartpark.payment_operation_token',
    public.payment_operation_token(),
    true
  );

  update public.bookings
  set payment_status = 'NOT_REQUIRED',
      updated_at = created_at;

  perform pg_catalog.set_config('smartpark.payment_operation_token', '', true);
end $$;

-- Privilege note: authenticated retains the existing table-level INSERT/UPDATE
-- grants on public.bookings from 0000_migration.sql. PostgreSQL column-level
-- REVOKE does not override those table-level grants, so this migration does not
-- claim column-level privilege protection. validate_booking() is the primary
-- protection against client manipulation of payment fields and statuses.

-- ---------------------------------------------------------------------------
-- 4. Payment idempotency indexes
-- ---------------------------------------------------------------------------

create unique index bookings_razorpay_order_id_key
  on public.bookings (razorpay_order_id)
  where razorpay_order_id is not null;

create unique index bookings_razorpay_payment_id_key
  on public.bookings (razorpay_payment_id)
  where razorpay_payment_id is not null;

-- ---------------------------------------------------------------------------
-- 5. Webhook event ledger
-- ---------------------------------------------------------------------------

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  event_id text not null unique,
  event_type text not null,
  booking_id uuid references public.bookings(id) on delete set null,
  razorpay_order_id text,
  razorpay_payment_id text,
  amount_paise bigint check (amount_paise >= 0),
  payload jsonb,
  created_at timestamptz not null default now()
);

alter table public.payment_events enable row level security;
revoke all on public.payment_events from public, anon, authenticated;
grant all on public.payment_events to service_role;

-- ---------------------------------------------------------------------------
-- 6. Availability helpers
-- ---------------------------------------------------------------------------
-- Keep the advisory busy-slot RPC and the listing availability RPC consistent
-- with the trigger: expired unpaid PENDING holds no longer consume a space.

create or replace function public.get_busy_slots(_listing_id uuid)
returns table (space_id uuid, start_time timestamptz, end_time timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select b.space_id, b.start_time, b.end_time
  from public.bookings b
  join public.parking_spaces s on s.id = b.space_id
  where s.listing_id = _listing_id
    and (
      b.status = 'CONFIRMED'
      or (
        b.status = 'PENDING'
        and (b.payment_expires_at is null or b.payment_expires_at > now())
      )
    )
    and b.end_time > now()
$$;

create or replace function public.get_listing_availability(_start timestamptz, _end timestamptz)
returns table (listing_id uuid, free_spaces int, total_spaces int)
language sql
stable
security definer
set search_path = public
as $$
  select s.listing_id,
    count(*) filter (where not exists (
      select 1
      from public.bookings b
      where b.space_id = s.id
        and (
          b.status = 'CONFIRMED'
          or (
            b.status = 'PENDING'
            and (b.payment_expires_at is null or b.payment_expires_at > now())
          )
        )
        and b.start_time < _end
        and b.end_time > _start
    ))::int,
    count(*)::int
  from public.parking_spaces s
  join public.parking_listings l on l.id = s.listing_id and l.status = 'APPROVED'
  where s.status = 'ACTIVE'
  group by s.listing_id
$$;

-- ---------------------------------------------------------------------------
-- 7. Secure payment confirmation
-- ---------------------------------------------------------------------------
-- SECURITY INVOKER is intentional: service_role already has the table
-- privileges, so this function does not escalate privileges. The caller must
-- have already verified the Razorpay signature/payment server-side; this
-- function only enforces database-state invariants.

create or replace function public.confirm_booking_payment(
  _booking_id uuid,
  _razorpay_order_id text,
  _razorpay_payment_id text,
  _amount_paise bigint
) returns public.bookings
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_booking public.bookings;
  v_expected_paise bigint;
begin
  -- Real database role check, not a client-controlled JWT/GUC flag.
  if current_user <> 'service_role' then
    raise exception 'Not authorized to confirm payments';
  end if;

  if _booking_id is null
     or _razorpay_order_id is null
     or _razorpay_payment_id is null
     or _amount_paise is null
     or _amount_paise <= 0
     or btrim(_razorpay_order_id) = ''
     or btrim(_razorpay_payment_id) = '' then
    raise exception 'Invalid payment confirmation';
  end if;

  select * into v_booking
  from public.bookings
  where id = _booking_id
  for update;

  if not found then
    raise exception 'Booking not found';
  end if;

  -- Idempotent replay: same booking, order, payment and amount is a no-op.
  if v_booking.status = 'CONFIRMED' and v_booking.payment_status = 'PAID' then
    if v_booking.razorpay_order_id = _razorpay_order_id
       and v_booking.razorpay_payment_id = _razorpay_payment_id
       and v_booking.amount_paid_paise = _amount_paise then
      return v_booking;
    end if;
    raise exception 'Booking was already confirmed with different payment details';
  end if;

  if v_booking.status <> 'PENDING' then
    raise exception 'Booking cannot be confirmed from its current status';
  end if;

  if v_booking.payment_status not in ('REQUIRES_PAYMENT', 'PROCESSING', 'FAILED') then
    raise exception 'Booking payment state cannot be confirmed';
  end if;

  if v_booking.payment_expires_at is null or v_booking.payment_expires_at <= now() then
    raise exception 'Payment window has expired';
  end if;

  if v_booking.razorpay_order_id is null then
    raise exception 'No Razorpay order is attached to the booking';
  end if;

  if v_booking.razorpay_order_id <> _razorpay_order_id then
    raise exception 'Razorpay order does not match booking';
  end if;

  if v_booking.razorpay_payment_id is not null
     and v_booking.razorpay_payment_id <> _razorpay_payment_id then
    raise exception 'Razorpay payment does not match booking';
  end if;

  v_expected_paise := round(v_booking.total_price * 100)::bigint;
  if v_expected_paise <> _amount_paise then
    raise exception 'Payment amount does not match booking total';
  end if;

  -- Mark this transaction as a trusted payment operation only after every
  -- invariant has passed.
  perform pg_catalog.set_config(
    'smartpark.payment_operation_token',
    public.payment_operation_token(),
    true
  );

  update public.bookings
  set status = 'CONFIRMED',
      payment_status = 'PAID',
      razorpay_order_id = _razorpay_order_id,
      razorpay_payment_id = _razorpay_payment_id,
      amount_paid_paise = _amount_paise,
      paid_at = now(),
      updated_at = now()
  where id = _booking_id
  returning * into v_booking;

  perform pg_catalog.set_config('smartpark.payment_operation_token', '', true);

  return v_booking;
end $$;

revoke all on function public.confirm_booking_payment(uuid, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.confirm_booking_payment(uuid, text, text, bigint)
  to service_role;

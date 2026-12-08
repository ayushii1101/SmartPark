-- SmartPark guard verification, durable customer QR codes and vehicle registration.
--
-- Depends on 0000-0009. Additive only: every existing booking/listing/payment
-- row is preserved. Historical bookings keep vehicle_registration = null and
-- parking_status = NOT_ENTERED because they were not captured by this flow.
--
-- Security model:
--   * The browser never sees the service-role key.
--   * QR tokens are signed with a private database secret and only a SHA-256
--     hash of the token is stored on the booking row.
--   * Guards verify and record entry/exit through SECURITY DEFINER RPCs that
--     check the caller's guard role, lock the booking row, and re-check state.
--   * Owners only read activity for their own listings through limited-column
--     RPCs. Guards only read their own recorded activity.
--   * Customer, admin and payment writes stay on the existing trigger paths.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. Parking status and booking verification columns
-- ---------------------------------------------------------------------------

do $$
begin
  create type public.parking_status as enum ('NOT_ENTERED', 'PARKED', 'EXITED');
exception
  when duplicate_object then null;
end $$;

alter table public.bookings
  add column if not exists vehicle_registration text,
  add column if not exists qr_token_hash text,
  add column if not exists qr_token_created_at timestamptz,
  add column if not exists parking_status public.parking_status not null default 'NOT_ENTERED',
  add column if not exists entry_verified_at timestamptz,
  add column if not exists exit_verified_at timestamptz,
  add column if not exists entry_verified_by uuid references public.profiles(id) on delete set null,
  add column if not exists exit_verified_by uuid references public.profiles(id) on delete set null;

-- Historical rows are intentionally left null. New bookings are required by
-- validate_booking() below to carry a normalized registration number.
alter table public.bookings
  drop constraint if exists bookings_vehicle_registration_format;
alter table public.bookings
  add constraint bookings_vehicle_registration_format check (
    vehicle_registration is null or vehicle_registration ~ '^[A-Z0-9]{6,15}$'
  );

create index if not exists bookings_parking_status_idx
  on public.bookings (parking_status, entry_verified_at desc);
create index if not exists bookings_entry_guard_idx
  on public.bookings (entry_verified_by, entry_verified_at desc);
create index if not exists bookings_exit_guard_idx
  on public.bookings (exit_verified_by, exit_verified_at desc);
create unique index if not exists bookings_qr_token_hash_key
  on public.bookings (qr_token_hash)
  where qr_token_hash is not null;

-- ---------------------------------------------------------------------------
-- 2. Private QR secret and trusted verification-operation marker
-- ---------------------------------------------------------------------------

create table if not exists public.booking_qr_secrets (
  singleton boolean primary key default true check (singleton),
  secret text not null
);

insert into public.booking_qr_secrets (singleton, secret)
select true, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
where not exists (select 1 from public.booking_qr_secrets where singleton = true);

alter table public.booking_qr_secrets enable row level security;
revoke all on public.booking_qr_secrets from public, anon, authenticated, service_role;

create table if not exists public.verification_operation_tokens (
  singleton boolean primary key default true check (singleton),
  token text not null
);

insert into public.verification_operation_tokens (singleton, token)
select true, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
where not exists (select 1 from public.verification_operation_tokens where singleton = true);

alter table public.verification_operation_tokens enable row level security;
revoke all on public.verification_operation_tokens from public, anon, authenticated, service_role;

create or replace function public.verification_operation_token()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select token from public.verification_operation_tokens where singleton = true
$$;

revoke all on function public.verification_operation_token() from public, anon, authenticated, service_role;
grant execute on function public.verification_operation_token() to service_role;

create or replace function public.is_trusted_verification_context()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    pg_catalog.current_setting('smartpark.verification_operation_token', true)
      = public.verification_operation_token(),
    false
  )
$$;

revoke all on function public.is_trusted_verification_context() from public, anon, authenticated, service_role;
grant execute on function public.is_trusted_verification_context() to service_role;

-- ---------------------------------------------------------------------------
-- 3. QR payload/hash helpers
-- ---------------------------------------------------------------------------

create or replace function public.booking_qr_payload(_booking_id uuid)
returns text
language sql
stable
security definer
set search_path = public, extensions
as $$
  select 'smartpark:booking:v1:' || _booking_id::text || ':' ||
    encode(
      hmac(
        'booking-qr:v1:' || _booking_id::text,
        (select secret from public.booking_qr_secrets where singleton = true),
        'sha256'
      ),
      'hex'
    )
$$;

revoke all on function public.booking_qr_payload(uuid) from public, anon, authenticated, service_role;
grant execute on function public.booking_qr_payload(uuid) to service_role;

create or replace function public.booking_qr_token_hash(_booking_id uuid)
returns text
language sql
stable
security definer
set search_path = public, extensions
as $$
  select encode(digest(public.booking_qr_payload(_booking_id), 'sha256'), 'hex')
$$;

revoke all on function public.booking_qr_token_hash(uuid) from public, anon, authenticated, service_role;
grant execute on function public.booking_qr_token_hash(uuid) to service_role;

-- Parses a scanned token, verifies its signature, and confirms the stored hash
-- still matches. Internal helper only; guard RPCs call it as their definer.
create or replace function public.resolve_booking_qr(_token text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_token text := btrim(coalesce(_token, ''));
  v_id uuid;
  v_expected text;
  v_stored text;
  v_hash text;
begin
  if v_token = '' or char_length(v_token) > 256 then
    raise exception 'This is not a valid SmartPark booking QR code';
  end if;

  if v_token !~ '^smartpark:booking:v1:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}:[0-9a-f]{64}$' then
    raise exception 'This is not a valid SmartPark booking QR code';
  end if;

  v_id := split_part(v_token, ':', 4)::uuid;
  v_expected := public.booking_qr_payload(v_id);

  if v_token is distinct from v_expected then
    raise exception 'This booking QR code is invalid or has been tampered with';
  end if;

  select qr_token_hash into v_stored from public.bookings where id = v_id;
  if not found then
    raise exception 'Booking not found';
  end if;

  v_hash := encode(digest(v_token, 'sha256'), 'hex');
  -- A QR is only valid when the booking has a stored hash and it matches.
  -- Legacy rows with a NULL hash must be opened by the customer first so the
  -- customer-facing RPC can create the hash.
  if v_stored is null or v_stored <> v_hash then
    raise exception 'This booking QR code is no longer valid';
  end if;

  return v_id;
end $$;

revoke all on function public.resolve_booking_qr(text) from public, anon, authenticated, service_role;

-- Customer-facing token retrieval. Deterministic and re-derivable so the QR
-- remains available on every visit without storing the raw token.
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

  if v_booking.status = 'CANCELLED' or v_booking.status = 'COMPLETED' then
    raise exception 'This booking is not valid for entry';
  end if;

  if v_booking.status <> 'CONFIRMED' or v_booking.payment_status <> 'PAID' then
    raise exception 'This booking has not been paid and confirmed';
  end if;

  -- A vehicle already inside keeps a valid QR for exit even after the booked
  -- end time. A booking that was never used expires at its end time.
  if v_booking.end_time <= now() and v_booking.parking_status <> 'PARKED' then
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

-- Shared projection for scan/action responses.
create or replace function public.booking_qr_details(
  _booking_id uuid,
  _action text,
  _message text
)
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
language sql
stable
security definer
set search_path = public
as $$
  select
    b.id,
    upper(substr(replace(b.id::text, '-', ''), 1, 8)),
    coalesce(nullif(btrim(p.full_name), ''), 'Customer'),
    b.vehicle_registration,
    l.title,
    l.address,
    l.city,
    s.space_number,
    b.start_time,
    b.end_time,
    b.payment_status,
    b.status,
    b.parking_status,
    b.entry_verified_at,
    b.exit_verified_at,
    _action,
    _message
  from public.bookings b
  join public.parking_spaces s on s.id = b.space_id
  join public.parking_listings l on l.id = s.listing_id
  join public.profiles p on p.id = b.user_id
  where b.id = _booking_id
$$;

revoke all on function public.booking_qr_details(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.booking_qr_details(uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Replace validate_booking() with vehicle/QR/guard protections
-- ---------------------------------------------------------------------------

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

      new.updated_at := now();
      return new;
    end if;

    if new.status <> 'CANCELLED'
       or old.status not in ('PENDING', 'CONFIRMED')
       or old.start_time <= now() then
      raise exception 'This booking can no longer be cancelled';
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

  -- QR and parking state belong to the payment/guard flows only.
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

-- New customer bookings may supply the registration number at insert time, but
-- cannot change it afterwards.
grant insert (vehicle_registration) on public.bookings to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Replace confirm_booking_payment() so a paid booking gets a QR hash
-- ---------------------------------------------------------------------------

create or replace function public.confirm_booking_payment(
  _booking_id uuid,
  _razorpay_order_id text,
  _razorpay_payment_id text,
  _amount_paise bigint
) returns public.bookings
language plpgsql
security invoker
set search_path = public, extensions
as $$
declare
  v_booking public.bookings;
  v_expected_paise bigint;
  v_qr_hash text;
begin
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

  if v_booking.status = 'CONFIRMED' and v_booking.payment_status = 'PAID' then
    if v_booking.razorpay_order_id = _razorpay_order_id
       and v_booking.razorpay_payment_id = _razorpay_payment_id
       and v_booking.amount_paid_paise = _amount_paise then
      if v_booking.qr_token_hash is null then
        v_qr_hash := public.booking_qr_token_hash(_booking_id);

        perform pg_catalog.set_config(
          'smartpark.payment_operation_token',
          public.payment_operation_token(),
          true
        );

        update public.bookings
        set qr_token_hash = v_qr_hash,
            qr_token_created_at = coalesce(qr_token_created_at, now()),
            updated_at = now()
        where id = _booking_id
        returning * into v_booking;

        perform pg_catalog.set_config('smartpark.payment_operation_token', '', true);
      end if;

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

  v_expected_paise := coalesce(v_booking.total_payable_paise, round(v_booking.total_price * 110)::bigint);
  if v_expected_paise <> _amount_paise then
    raise exception 'Payment amount does not match booking total';
  end if;

  v_qr_hash := public.booking_qr_token_hash(_booking_id);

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
      qr_token_hash = v_qr_hash,
      qr_token_created_at = now(),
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

-- ---------------------------------------------------------------------------
-- 6. Guard scan and entry/exit RPCs
-- ---------------------------------------------------------------------------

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

  if v_booking.status <> 'CONFIRMED' or v_booking.payment_status <> 'PAID' then
    v_action := null;
    v_message := 'Booking is not paid and confirmed. Entry is not allowed.';
  elsif v_booking.parking_status = 'PARKED' then
    v_action := 'EXIT';
    v_message := 'Vehicle is currently parked. Record exit.';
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

  if v_booking.status <> 'CONFIRMED' or v_booking.payment_status <> 'PAID' then
    raise exception 'Booking is not paid and confirmed';
  end if;

  v_hash := encode(digest(btrim(_token), 'sha256'), 'hex');

  -- Re-check against the freshly locked row to close the window between
  -- resolve_booking_qr() and the row lock, and to reject a NULL stored hash.
  if v_booking.qr_token_hash is null or v_booking.qr_token_hash <> v_hash then
    raise exception 'This booking QR code is no longer valid';
  end if;

  if v_action = 'ENTRY' then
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

revoke all on function public.inspect_booking_qr(text) from public, anon, authenticated;
grant execute on function public.inspect_booking_qr(text) to authenticated;

revoke all on function public.verify_booking_qr(text, text) from public, anon, authenticated;
grant execute on function public.verify_booking_qr(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Guard dashboard activity (scoped to the signed-in guard)
-- ---------------------------------------------------------------------------

create or replace function public.guard_dashboard_stats()
returns table (
  today_entries bigint,
  currently_parked bigint,
  today_exits bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'guard') then
    raise exception 'Guard access required';
  end if;

  return query
  select
    count(*) filter (
      where b.entry_verified_by = auth.uid()
        and b.entry_verified_at is not null
        and (b.entry_verified_at at time zone 'Asia/Kolkata')::date
          = (now() at time zone 'Asia/Kolkata')::date
    ),
    count(*) filter (
      where b.entry_verified_by = auth.uid()
        and b.parking_status = 'PARKED'
    ),
    count(*) filter (
      where b.exit_verified_by = auth.uid()
        and b.exit_verified_at is not null
        and (b.exit_verified_at at time zone 'Asia/Kolkata')::date
          = (now() at time zone 'Asia/Kolkata')::date
    )
  from public.bookings b;
end $$;

create or replace function public.guard_activity_feed(_limit integer default 25)
returns table (
  booking_id uuid,
  booking_reference text,
  customer_name text,
  vehicle_registration text,
  listing_title text,
  listing_address text,
  listing_city text,
  space_number text,
  action text,
  occurred_at timestamptz,
  parking_status public.parking_status
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'guard') then
    raise exception 'Guard access required';
  end if;

  return query
  select events.booking_id, events.booking_reference, events.customer_name,
         events.vehicle_registration, events.listing_title, events.listing_address,
         events.listing_city, events.space_number, events.action,
         events.occurred_at, events.parking_status
  from (
    select b.id as booking_id,
      upper(substr(replace(b.id::text, '-', ''), 1, 8)) as booking_reference,
      coalesce(nullif(btrim(p.full_name), ''), 'Customer') as customer_name,
      b.vehicle_registration,
      l.title as listing_title,
      l.address as listing_address,
      l.city as listing_city,
      s.space_number,
      'ENTRY'::text as action,
      b.entry_verified_at as occurred_at,
      b.parking_status
    from public.bookings b
    join public.parking_spaces s on s.id = b.space_id
    join public.parking_listings l on l.id = s.listing_id
    join public.profiles p on p.id = b.user_id
    where public.has_role(auth.uid(), 'guard')
      and b.entry_verified_by = auth.uid()
      and b.entry_verified_at is not null

    union all

    select b.id,
      upper(substr(replace(b.id::text, '-', ''), 1, 8)),
      coalesce(nullif(btrim(p.full_name), ''), 'Customer'),
      b.vehicle_registration,
      l.title,
      l.address,
      l.city,
      s.space_number,
      'EXIT'::text,
      b.exit_verified_at,
      b.parking_status
    from public.bookings b
    join public.parking_spaces s on s.id = b.space_id
    join public.parking_listings l on l.id = s.listing_id
    join public.profiles p on p.id = b.user_id
    where public.has_role(auth.uid(), 'guard')
      and b.exit_verified_by = auth.uid()
      and b.exit_verified_at is not null
  ) events
  order by events.occurred_at desc
  limit greatest(1, least(coalesce(_limit, 25), 100));
end $$;

revoke all on function public.guard_dashboard_stats() from public, anon, authenticated;
grant execute on function public.guard_dashboard_stats() to authenticated;

revoke all on function public.guard_activity_feed(integer) from public, anon, authenticated;
grant execute on function public.guard_activity_feed(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Owner parking activity (scoped to the signed-in owner's listings)
-- ---------------------------------------------------------------------------

create or replace function public.owner_parking_stats()
returns table (
  today_entries bigint,
  currently_parked bigint,
  today_exits bigint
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
    count(*) filter (
      where b.entry_verified_at is not null
        and (b.entry_verified_at at time zone 'Asia/Kolkata')::date
          = (now() at time zone 'Asia/Kolkata')::date
    ),
    count(*) filter (where b.parking_status = 'PARKED'),
    count(*) filter (
      where b.exit_verified_at is not null
        and (b.exit_verified_at at time zone 'Asia/Kolkata')::date
          = (now() at time zone 'Asia/Kolkata')::date
    )
  from public.bookings b
  join public.parking_spaces s on s.id = b.space_id
  join public.parking_listings l on l.id = s.listing_id
  where l.owner_id = auth.uid();
end $$;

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
    b.created_at,
    b.updated_at
  from public.bookings b
  join public.parking_spaces s on s.id = b.space_id
  join public.parking_listings l on l.id = s.listing_id
  join public.profiles p on p.id = b.user_id
  left join public.profiles eg on eg.id = b.entry_verified_by
  left join public.profiles xg on xg.id = b.exit_verified_by
  where l.owner_id = auth.uid()
  order by coalesce(b.exit_verified_at, b.entry_verified_at, b.created_at) desc
  limit greatest(1, least(coalesce(_limit, 200), 500));
end $$;

revoke all on function public.owner_parking_stats() from public, anon, authenticated;
grant execute on function public.owner_parking_stats() to authenticated;

revoke all on function public.owner_parking_activity(integer) from public, anon, authenticated;
grant execute on function public.owner_parking_activity(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Guard invitations and owner guard management
-- ---------------------------------------------------------------------------

create table if not exists public.guard_invitations (
  id uuid primary key default gen_random_uuid(),
  invited_by uuid not null references public.profiles(id) on delete cascade,
  email text not null check (char_length(email) between 3 and 254 and position('@' in email) > 1),
  token_hash text not null unique,
  status text not null default 'PENDING' check (status in ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')),
  accepted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  revoked_at timestamptz
);

create unique index if not exists guard_invitations_pending_email_key
  on public.guard_invitations (invited_by, lower(email))
  where status = 'PENDING';
create index if not exists guard_invitations_invited_by_idx
  on public.guard_invitations (invited_by, created_at desc);
create index if not exists guard_invitations_token_hash_idx
  on public.guard_invitations (token_hash);

grant select on public.guard_invitations to authenticated;
grant all on public.guard_invitations to service_role;
alter table public.guard_invitations enable row level security;

drop policy if exists "owner reads own guard invitations" on public.guard_invitations;
create policy "owner reads own guard invitations" on public.guard_invitations
  for select to authenticated
  using (invited_by = auth.uid() or public.has_role(auth.uid(), 'admin'));

-- Direct writes are deliberately not granted. The invite server function uses
-- the service role, activation uses activate_guard_invite(), and revocation
-- uses owner_revoke_guard().

create or replace function public.owner_list_guards()
returns table (
  invitation_id uuid,
  email text,
  status text,
  invited_at timestamptz,
  accepted_at timestamptz,
  expires_at timestamptz,
  guard_user_id uuid,
  guard_name text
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
    gi.id,
    gi.email,
    gi.status,
    gi.created_at,
    gi.accepted_at,
    gi.expires_at,
    gi.accepted_by,
    nullif(btrim(p.full_name), '')
  from public.guard_invitations gi
  left join public.profiles p on p.id = gi.accepted_by
  where gi.invited_by = auth.uid()
  order by gi.created_at desc;
end $$;

revoke all on function public.owner_list_guards() from public, anon, authenticated;
grant execute on function public.owner_list_guards() to authenticated;

create or replace function public.owner_revoke_guard(_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invitation public.guard_invitations%rowtype;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'owner') then
    raise exception 'Owner access required';
  end if;

  select * into v_invitation
  from public.guard_invitations
  where id = _invitation_id and invited_by = auth.uid()
  for update;

  if not found then
    raise exception 'Invitation not found';
  end if;

  if v_invitation.status = 'REVOKED' then
    return;
  end if;

  update public.guard_invitations
  set status = 'REVOKED',
      revoked_at = now()
  where id = v_invitation.id;

  -- Remove the guard role only when no other owner's accepted invitation still
  -- grants it. This prevents one owner from disabling another owner's guard.
  if v_invitation.accepted_by is not null
     and not exists (
       select 1
       from public.guard_invitations other
       where other.accepted_by = v_invitation.accepted_by
         and other.status = 'ACCEPTED'
         and other.id <> v_invitation.id
     ) then
    delete from public.user_roles
    where user_id = v_invitation.accepted_by and role = 'guard';
  end if;
end $$;

revoke all on function public.owner_revoke_guard(uuid) from public, anon, authenticated;
grant execute on function public.owner_revoke_guard(uuid) to authenticated;

-- Per-owner semantics: this only revokes the calling owner's invitation. The
-- guard keeps the role while another owner still has an accepted invitation.
-- There is intentionally no global guard-deactivation RPC.
comment on function public.owner_revoke_guard(uuid) is
  'Revokes only the calling owner''s guard invitation. Global guard deactivation is not supported.';

create or replace function public.activate_guard_invite(_token text)
returns table (
  invitation_id uuid,
  email text,
  accepted_at timestamptz
)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_token text := btrim(coalesce(_token, ''));
  v_hash text;
  v_invitation public.guard_invitations%rowtype;
  v_email text;
begin
  if auth.uid() is null then
    raise exception 'Log in with the invited email address to activate guard access';
  end if;

  if v_token = '' or char_length(v_token) > 256 then
    raise exception 'This invitation link is invalid';
  end if;

  v_hash := encode(digest(v_token, 'sha256'), 'hex');

  select * into v_invitation
  from public.guard_invitations
  where token_hash = v_hash
  for update;

  if not found then
    raise exception 'This invitation link is invalid or has already been used';
  end if;

  if v_invitation.status <> 'PENDING' then
    raise exception 'This invitation is no longer active';
  end if;

  if v_invitation.expires_at <= now() then
    raise exception 'This invitation has expired. Ask the owner to invite you again';
  end if;

  -- Qualify the column: the function's `email` OUT parameter would otherwise
  -- make this reference ambiguous and break activation.
  select u.email into v_email from auth.users u where u.id = auth.uid();

  if v_email is null or lower(v_email) <> lower(v_invitation.email) then
    raise exception 'This invitation was sent to a different email address';
  end if;

  insert into public.user_roles (user_id, role)
  values (auth.uid(), 'guard')
  on conflict (user_id, role) do nothing;

  update public.guard_invitations
  set status = 'ACCEPTED',
      accepted_by = auth.uid(),
      accepted_at = now()
  where id = v_invitation.id
  returning * into v_invitation;

  return query
    select v_invitation.id, v_invitation.email, v_invitation.accepted_at;
end $$;

revoke all on function public.activate_guard_invite(text) from public, anon, authenticated;
grant execute on function public.activate_guard_invite(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Documentation comments
-- ---------------------------------------------------------------------------

comment on column public.bookings.vehicle_registration is
  'Normalized vehicle registration captured at booking time. Null for legacy bookings.';
comment on column public.bookings.qr_token_hash is
  'SHA-256 hash of the signed customer QR token. The raw token is never stored.';
comment on column public.bookings.parking_status is
  'Guard-controlled physical parking state. Independent of payment_status.';
comment on table public.guard_invitations is
  'Owner-issued guard invitations. Raw tokens are emailed and stored only as SHA-256 hashes.';

-- ---------------------------------------------------------------------------
-- 11. Realtime (best effort)
-- ---------------------------------------------------------------------------
-- Dashboards subscribe to booking changes as an accelerator but also poll and
-- expose manual refresh, so this is safe to skip when the publication is
-- managed outside the migration (for example, toggled from the dashboard).
-- Realtime still applies RLS per subscriber: guards may not receive row
-- events and fall back to polling the limited-column RPCs.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.bookings;
    exception
      when duplicate_object then null;
    end;
  end if;
end $$;

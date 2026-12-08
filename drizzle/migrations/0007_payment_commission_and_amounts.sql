-- SmartPark Razorpay Phase 2: commission breakdown and payable amount (review only).
--
-- Adds authoritative rent/fee/total-payable fields. Commission is 10% of rent.
-- All amounts are stored as integer paise for payment operations. Existing
-- bookings are backfilled from total_price as rent-only records.
--
-- Depends on 0003/0004/0005. Do not apply automatically.

alter table public.bookings
  add column if not exists rent_amount_paise bigint check (rent_amount_paise >= 0),
  add column if not exists platform_fee_paise bigint check (platform_fee_paise >= 0),
  add column if not exists total_payable_paise bigint check (total_payable_paise >= 0);

-- Backfill existing rows: total_price is rent amount in INR.
-- Uses the existing trusted payment-operation token so this data-only migration
-- backfill can update historical rows without weakening validate_booking().
-- The token is only obtainable via payment_operation_token() (service_role), and
-- is_trusted_payment_context() does not bypass RLS/grants for normal users.
do $$
begin
  perform pg_catalog.set_config(
    'smartpark.payment_operation_token',
    public.payment_operation_token(),
    true
  );

  update public.bookings
  set rent_amount_paise = round(total_price * 100)::bigint,
      platform_fee_paise = round(total_price * 10)::bigint,
      total_payable_paise = round(total_price * 110)::bigint
  where rent_amount_paise is null
     or platform_fee_paise is null
     or total_payable_paise is null;

  perform pg_catalog.set_config('smartpark.payment_operation_token', '', true);
end $$;

alter table public.bookings
  alter column rent_amount_paise set not null,
  alter column platform_fee_paise set not null,
  alter column total_payable_paise set not null;

-- Replace validate_booking() to compute rent/fee/payable on insert and protect
-- these fields from non-trusted updates. Based on 0004 definition.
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

    if public.has_role(auth.uid(), 'admin') then
      if new.payment_status is distinct from old.payment_status
         or new.razorpay_order_id is distinct from old.razorpay_order_id
         or new.razorpay_payment_id is distinct from old.razorpay_payment_id
         or new.amount_paid_paise is distinct from old.amount_paid_paise
         or new.paid_at is distinct from old.paid_at
         or new.payment_expires_at is distinct from old.payment_expires_at
         or new.rent_amount_paise is distinct from old.rent_amount_paise
         or new.platform_fee_paise is distinct from old.platform_fee_paise
         or new.total_payable_paise is distinct from old.total_payable_paise then
        raise exception 'Payment details cannot be edited directly';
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
       or new.total_payable_paise <> old.total_payable_paise then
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

  -- Client-supplied payment data is never accepted on a new booking.
  new.status := 'PENDING';
  new.payment_status := 'REQUIRES_PAYMENT';
  new.razorpay_order_id := null;
  new.razorpay_payment_id := null;
  new.amount_paid_paise := null;
  new.paid_at := null;
  new.payment_expires_at := now() + interval '15 minutes';
  new.updated_at := now();

  new.user_id := auth.uid();

  return new;
end $$;

-- Replace confirm_booking_payment to validate against total payable (rent + 10% fee).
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

-- Update amount checks to use total_payable_paise.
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
  v_payable bigint;
begin
  perform public.payment_attempt_assert_service_role();

  if _booking_id is null or _user_id is null then raise exception 'Booking and user are required'; end if;
  if _attempt_key is null or btrim(_attempt_key) = '' then raise exception 'Attempt key is required'; end if;
  if _receipt is null or btrim(_receipt) = '' then raise exception 'Receipt is required'; end if;
  if _expected_amount_paise is null or _expected_amount_paise <= 0 then raise exception 'Expected amount must be positive'; end if;
  if _currency is null or btrim(_currency) = '' then raise exception 'Currency is required'; end if;
  if _claim_expires_at is null or _claim_expires_at <= now() then raise exception 'Claim lease expiry must be in the future'; end if;

  select * into v_booking from public.bookings where id = _booking_id for update;
  if not found then raise exception 'Booking not found'; end if;
  if v_booking.user_id <> _user_id then raise exception 'Booking does not belong to user'; end if;
  if v_booking.status <> 'PENDING' or v_booking.payment_status <> 'REQUIRES_PAYMENT' then raise exception 'Booking is not awaiting payment'; end if;
  if v_booking.payment_expires_at is null or v_booking.payment_expires_at <= now() then raise exception 'Payment window has expired'; end if;

  v_payable := coalesce(v_booking.total_payable_paise, round(v_booking.total_price * 110)::bigint);
  if v_payable <> _expected_amount_paise then raise exception 'Expected amount does not match booking total payable'; end if;

  select * into v_conflict
  from public.payment_attempts
  where booking_id = _booking_id
    and status in ('CLAIMED', 'CREATE_PENDING', 'ORDER_CREATED', 'REQUIRES_RECONCILIATION')
  order by created_at desc, id desc
  limit 1
  for update;
  if found then raise exception 'An active or reconciliation payment attempt already exists for this booking'; end if;

  insert into public.payment_attempts (
    booking_id, user_id, attempt_key, receipt, expected_amount_paise, currency, status, claim_expires_at, updated_at
  ) values (
    _booking_id, _user_id, btrim(_attempt_key), btrim(_receipt), _expected_amount_paise, btrim(_currency), 'CLAIMED', _claim_expires_at, now()
  ) returning * into v_attempt;
  return v_attempt;
exception when unique_violation then
  raise exception 'Payment attempt claim conflicts with existing attempt state';
end $$;

revoke all on function public.claim_payment_attempt(uuid, uuid, text, text, bigint, text, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_payment_attempt(uuid, uuid, text, text, bigint, text, timestamptz) to service_role;

-- Also replace amount-sensitive attempt RPCs missed by 0005/0007 draft.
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
  v_payable bigint;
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

  v_payable := coalesce(v_booking.total_payable_paise, round(v_booking.total_price * 110)::bigint);
  if v_payable <> v_attempt.expected_amount_paise then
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
  v_payable bigint;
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

  v_payable := coalesce(v_booking.total_payable_paise, round(v_booking.total_price * 110)::bigint);
  if v_payable <> v_attempt.expected_amount_paise then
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

  v_expected_paise := coalesce(v_booking.total_payable_paise, round(v_booking.total_price * 110)::bigint);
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

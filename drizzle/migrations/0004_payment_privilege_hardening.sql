-- SmartPark Razorpay Phase 1 hardening: H1 booking privilege restriction + M1
-- admin payment-field guard.
--
-- Forward-only migration. Assumes 0000-0003 have already been applied.
-- 0003_payment_foundation.sql has already been executed and is intentionally
-- left unchanged.
--
-- This migration does not change booking/payment workflow, does not confirm
-- payments, does not add webhooks/refunds/Phase 3 behavior, and does not modify
-- booking rows or payment data.

-- ---------------------------------------------------------------------------
-- H1: Restrict authenticated booking write privileges
-- ---------------------------------------------------------------------------
-- 0000_migration.sql granted table-level SELECT, INSERT, UPDATE on
-- public.bookings to authenticated. PostgreSQL column-level REVOKE does not
-- override a table-level GRANT, so this migration removes the broad table-level
-- write grants and grants only the minimum columns required by current customer
-- flows.
--
-- Existing authenticated booking writes in application code:
--   * INSERT: user_id, space_id, start_time, end_time (src/lib/bookings.ts)
--   * UPDATE: status only, for customer cancellation (src/lib/bookings.ts)
--
-- RLS policies are unchanged. Service-role table privileges from 0000 remain.

revoke insert, update on public.bookings from authenticated;

grant insert (user_id, space_id, start_time, end_time)
  on public.bookings
  to authenticated;

grant update (status)
  on public.bookings
  to authenticated;

-- ---------------------------------------------------------------------------
-- M1: Prevent normal admin updates from directly mutating payment fields
-- ---------------------------------------------------------------------------
-- Complete replacement of validate_booking() based on the applied 0003
-- definition. Trusted payment-context updates still pass through. Non-trusted
-- admin updates are rejected before the admin bypass if they change payment
-- fields. All existing insert validation, customer cancellation rules, pricing,
-- overlap checks, trusted-context protections, and updated_at behavior remain.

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

    if public.has_role(auth.uid(), 'admin') then
      if new.payment_status is distinct from old.payment_status
         or new.razorpay_order_id is distinct from old.razorpay_order_id
         or new.razorpay_payment_id is distinct from old.razorpay_payment_id
         or new.amount_paid_paise is distinct from old.amount_paid_paise
         or new.paid_at is distinct from old.paid_at
         or new.payment_expires_at is distinct from old.payment_expires_at then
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

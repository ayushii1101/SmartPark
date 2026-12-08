
create type public.app_role as enum ('admin','owner','user');
create type public.listing_status as enum ('PENDING','APPROVED','REJECTED','INACTIVE');
create type public.booking_status as enum ('PENDING','CONFIRMED','CANCELLED','COMPLETED');
create type public.space_status as enum ('ACTIVE','INACTIVE');
create type public.report_status as enum ('OPEN','RESOLVED','DISMISSED');
create type public.price_unit as enum ('HOUR','DAY','MONTH');
create type public.vehicle_type as enum ('CAR','BIKE','SUV','TRUCK','ANY');

-- profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text,
  profile_image text,
  created_at timestamptz not null default now()
);
grant select, insert, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;

-- roles
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;

create policy "own roles readable" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(),'admin'));

create policy "profiles self read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.has_role(auth.uid(),'admin'));
create policy "profiles self update" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy "profiles self insert" on public.profiles for insert to authenticated
  with check (id = auth.uid());

-- signup trigger: only user/owner from public registration
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare r text := coalesce(new.raw_user_meta_data->>'role','user');
begin
  insert into public.profiles (id, full_name, phone)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''), new.raw_user_meta_data->>'phone');
  insert into public.user_roles (user_id, role)
  values (new.id, case when lower(r) = 'owner' then 'owner'::public.app_role else 'user'::public.app_role end);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- listings
create table public.parking_listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text not null default '',
  address text not null,
  city text not null,
  latitude double precision,
  longitude double precision,
  vehicle_type public.vehicle_type not null default 'CAR',
  price numeric(10,2) not null check (price >= 0),
  price_unit public.price_unit not null default 'HOUR',
  capacity int not null default 1 check (capacity > 0),
  amenities text[] not null default '{}',
  images text[] not null default '{}',
  status public.listing_status not null default 'PENDING',
  created_at timestamptz not null default now()
);
grant select on public.parking_listings to anon;
grant select, insert, update, delete on public.parking_listings to authenticated;
grant all on public.parking_listings to service_role;
alter table public.parking_listings enable row level security;
create policy "approved public" on public.parking_listings for select to anon, authenticated
  using (status = 'APPROVED' or owner_id = auth.uid() or public.has_role(auth.uid(),'admin'));
create policy "owner insert" on public.parking_listings for insert to authenticated
  with check (owner_id = auth.uid() and public.has_role(auth.uid(),'owner') and status = 'PENDING');
create policy "owner update" on public.parking_listings for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "admin update" on public.parking_listings for update to authenticated
  using (public.has_role(auth.uid(),'admin'));
create policy "owner delete" on public.parking_listings for delete to authenticated
  using (owner_id = auth.uid() or public.has_role(auth.uid(),'admin'));

-- owners may only toggle between PENDING-on-edit and INACTIVE; never self-approve
create or replace function public.guard_listing_status()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if public.has_role(auth.uid(),'admin') then return new; end if;
  if new.status is distinct from old.status then
    if not (new.status = 'INACTIVE' or (new.status = 'PENDING' and old.status in ('INACTIVE','REJECTED','APPROVED'))) then
      raise exception 'Only admins can approve or reject listings';
    end if;
  end if;
  return new;
end $$;
create trigger trg_guard_listing_status before update on public.parking_listings
  for each row execute function public.guard_listing_status();

-- spaces
create table public.parking_spaces (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.parking_listings(id) on delete cascade,
  space_number text not null,
  status public.space_status not null default 'ACTIVE',
  unique (listing_id, space_number)
);
grant select on public.parking_spaces to anon;
grant select, insert, update, delete on public.parking_spaces to authenticated;
grant all on public.parking_spaces to service_role;
alter table public.parking_spaces enable row level security;
create policy "spaces visible with listing" on public.parking_spaces for select to anon, authenticated
  using (exists (select 1 from public.parking_listings l where l.id = listing_id));
create policy "owner manage spaces" on public.parking_spaces for all to authenticated
  using (exists (select 1 from public.parking_listings l where l.id = listing_id and l.owner_id = auth.uid()))
  with check (exists (select 1 from public.parking_listings l where l.id = listing_id and l.owner_id = auth.uid()));

-- bookings
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  space_id uuid not null references public.parking_spaces(id) on delete cascade,
  start_time timestamptz not null,
  end_time timestamptz not null,
  total_price numeric(10,2) not null default 0,
  status public.booking_status not null default 'CONFIRMED',
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);
create index on public.bookings (space_id, start_time, end_time);
grant select, insert, update on public.bookings to authenticated;
grant all on public.bookings to service_role;
alter table public.bookings enable row level security;
create policy "booking read" on public.bookings for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(),'admin') or exists (
    select 1 from public.parking_spaces s join public.parking_listings l on l.id = s.listing_id
    where s.id = space_id and l.owner_id = auth.uid()));
create policy "booking insert" on public.bookings for insert to authenticated
  with check (user_id = auth.uid());
create policy "booking update own or admin" on public.bookings for update to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(),'admin'));

create or replace function public.validate_booking()
returns trigger language plpgsql security definer set search_path = public
as $$
declare l record; hrs numeric;
begin
  if tg_op = 'UPDATE' then
    if not public.has_role(auth.uid(),'admin') then
      if new.status <> 'CANCELLED' or old.status not in ('PENDING','CONFIRMED') or old.start_time <= now() then
        raise exception 'This booking can no longer be cancelled';
      end if;
      if new.start_time <> old.start_time or new.end_time <> old.end_time or new.space_id <> old.space_id or new.total_price <> old.total_price then
        raise exception 'Bookings cannot be edited';
      end if;
    end if;
    return new;
  end if;

  if new.start_time < now() - interval '5 minutes' then raise exception 'Start time must be in the future'; end if;
  select pl.* into l from public.parking_spaces s join public.parking_listings pl on pl.id = s.listing_id
    where s.id = new.space_id and s.status = 'ACTIVE';
  if not found or l.status <> 'APPROVED' then raise exception 'This parking space is not available'; end if;

  perform pg_advisory_xact_lock(hashtext(new.space_id::text));
  if exists (select 1 from public.bookings b where b.space_id = new.space_id
      and b.status in ('PENDING','CONFIRMED')
      and b.start_time < new.end_time and b.end_time > new.start_time) then
    raise exception 'This space is already booked for the selected time';
  end if;

  hrs := extract(epoch from (new.end_time - new.start_time)) / 3600.0;
  new.total_price := round(l.price * case l.price_unit
    when 'HOUR' then ceil(hrs)
    when 'DAY' then ceil(hrs / 24.0)
    else ceil(hrs / (24.0*30)) end, 2);
  new.status := 'CONFIRMED';
  new.user_id := auth.uid();
  return new;
end $$;
create trigger trg_validate_booking before insert or update on public.bookings
  for each row execute function public.validate_booking();

-- public busy slots (no personal data)
create or replace function public.get_busy_slots(_listing_id uuid)
returns table (space_id uuid, start_time timestamptz, end_time timestamptz)
language sql stable security definer set search_path = public
as $$
  select b.space_id, b.start_time, b.end_time from public.bookings b
  join public.parking_spaces s on s.id = b.space_id
  where s.listing_id = _listing_id and b.status in ('PENDING','CONFIRMED') and b.end_time > now()
$$;
grant execute on function public.get_busy_slots(uuid) to anon, authenticated;

-- reviews
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.parking_listings(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);
grant select on public.reviews to anon;
grant select, insert, delete on public.reviews to authenticated;
grant all on public.reviews to service_role;
alter table public.reviews enable row level security;
create policy "reviews public" on public.reviews for select to anon, authenticated using (true);
create policy "review own completed booking" on public.reviews for insert to authenticated
  with check (user_id = auth.uid() and exists (
    select 1 from public.bookings b join public.parking_spaces s on s.id = b.space_id
    where b.id = booking_id and b.user_id = auth.uid() and s.listing_id = reviews.listing_id
      and b.end_time < now() and b.status <> 'CANCELLED'));
create policy "review delete" on public.reviews for delete to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(),'admin'));

-- reports
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.parking_listings(id) on delete cascade,
  description text not null,
  status public.report_status not null default 'OPEN',
  created_at timestamptz not null default now()
);
grant select, insert, update on public.reports to authenticated;
grant all on public.reports to service_role;
alter table public.reports enable row level security;
create policy "report insert" on public.reports for insert to authenticated with check (reporter_id = auth.uid());
create policy "report read" on public.reports for select to authenticated
  using (reporter_id = auth.uid() or public.has_role(auth.uid(),'admin'));
create policy "report admin update" on public.reports for update to authenticated
  using (public.has_role(auth.uid(),'admin'));

-- storage policies for parking-images bucket
create policy "parking images public read" on storage.objects for select
  using (bucket_id = 'parking-images');
create policy "owners upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'parking-images' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "owners delete own images" on storage.objects for delete to authenticated
  using (bucket_id = 'parking-images' and (storage.foldername(name))[1] = auth.uid()::text);

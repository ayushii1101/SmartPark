
create or replace function public.get_listing_availability(_start timestamptz, _end timestamptz)
returns table (listing_id uuid, free_spaces int, total_spaces int)
language sql stable security definer set search_path = public
as $$
  select s.listing_id,
    count(*) filter (where not exists (
      select 1 from public.bookings b where b.space_id = s.id and b.status in ('PENDING','CONFIRMED')
        and b.start_time < _end and b.end_time > _start))::int,
    count(*)::int
  from public.parking_spaces s
  join public.parking_listings l on l.id = s.listing_id and l.status = 'APPROVED'
  where s.status = 'ACTIVE'
  group by s.listing_id
$$;
grant execute on function public.get_listing_availability(timestamptz, timestamptz) to anon, authenticated;

create or replace function public.get_listing_ratings()
returns table (listing_id uuid, avg_rating numeric, review_count int)
language sql stable security definer set search_path = public
as $$ select listing_id, round(avg(rating)::numeric,1), count(*)::int from public.reviews group by listing_id $$;
grant execute on function public.get_listing_ratings() to anon, authenticated;

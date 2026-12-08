-- Listings are published as soon as an owner saves them. Admin approval is no
-- longer required for public visibility.

-- New listings default to the public status.
alter table public.parking_listings alter column status set default 'APPROVED';

-- Allow owners to insert an already-published listing.
drop policy if exists "owner insert" on public.parking_listings;
create policy "owner insert" on public.parking_listings for insert to authenticated
  with check (
    owner_id = auth.uid()
    and public.has_role(auth.uid(), 'owner')
    and status = 'APPROVED'
  );

-- Owners may publish or deactivate their own listings. Approval and rejection
-- are no longer part of the owner status transition.
create or replace function public.guard_listing_status()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if public.has_role(auth.uid(), 'admin') then return new; end if;
  if new.status is distinct from old.status then
    if new.status not in ('APPROVED', 'INACTIVE') then
      raise exception 'Owners can only publish or deactivate listings';
    end if;
  end if;
  return new;
end $$;

-- Existing listings that were waiting for approval become public. Deactivated
-- (INACTIVE) and rejected (REJECTED) listings stay hidden.
update public.parking_listings set status = 'APPROVED' where status = 'PENDING';

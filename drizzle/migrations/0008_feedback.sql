-- SmartPark user feedback system.
--
-- Adds a feedback table for authenticated users, a category/status enum pair,
-- admin-managed status and response fields, indexes for the admin and history
-- views, row-level security, and a private storage bucket for optional
-- screenshots.
--
-- Additive only. No existing tables, rows, grants or policies are removed.
-- Depends on 0000 (profiles, has_role) and is safe to run after 0007.

do $$
begin
  create type public.feedback_category as enum (
    'GENERAL',
    'BUG',
    'UI_UX',
    'BOOKING',
    'PAYMENT',
    'OTHER'
  );
exception
  when duplicate_object then null;
end $$;

do $$
begin
  create type public.feedback_status as enum (
    'PENDING',
    'UNDER_REVIEW',
    'RESOLVED',
    'REJECTED'
  );
exception
  when duplicate_object then null;
end $$;

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  category public.feedback_category not null default 'GENERAL',
  rating int not null check (rating between 1 and 5),
  message text not null check (char_length(btrim(message)) between 10 and 2000),
  contact_email text check (
    contact_email is null
    or (char_length(contact_email) <= 254 and position('@' in contact_email) > 1)
  ),
  attachment_path text check (attachment_path is null or char_length(attachment_path) <= 512),
  status public.feedback_status not null default 'PENDING',
  admin_response text check (admin_response is null or char_length(admin_response) <= 2000),
  responded_by uuid references public.profiles(id) on delete set null,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists feedback_user_created_idx
  on public.feedback (user_id, created_at desc);
create index if not exists feedback_status_created_idx
  on public.feedback (status, created_at desc);
create index if not exists feedback_category_created_idx
  on public.feedback (category, created_at desc);
create index if not exists feedback_rating_idx
  on public.feedback (rating);

grant select, insert, update on public.feedback to authenticated;
grant all on public.feedback to service_role;
alter table public.feedback enable row level security;

-- Users read their own feedback. Admins can read every submission.
drop policy if exists "feedback own read" on public.feedback;
create policy "feedback own read" on public.feedback for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

-- Users can only create a fresh pending submission for themselves. Status and
-- response fields cannot be seeded by the client.
drop policy if exists "feedback own insert" on public.feedback;
create policy "feedback own insert" on public.feedback for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'PENDING'
    and admin_response is null
    and responded_by is null
    and responded_at is null
  );

-- Only admins can change status, admin response or responder metadata. There is
-- deliberately no user update policy, so a user cannot edit administrative
-- fields (or their own message) through the API.
drop policy if exists "feedback admin update" on public.feedback;
create policy "feedback admin update" on public.feedback for update to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

create or replace function public.touch_feedback_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists feedback_touch_updated_at on public.feedback;
create trigger feedback_touch_updated_at
  before update on public.feedback
  for each row execute function public.touch_feedback_updated_at();

-- Private bucket for optional screenshots. Files are stored under
-- <user-id>/<uuid>.<ext> so storage policies can restrict access by folder.
insert into storage.buckets (id, name, public)
values ('feedback-attachments', 'feedback-attachments', false)
on conflict (id) do nothing;

drop policy if exists "feedback attachments read own or admin" on storage.objects;
create policy "feedback attachments read own or admin" on storage.objects for select to authenticated
  using (
    bucket_id = 'feedback-attachments'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.has_role(auth.uid(), 'admin')
    )
  );

drop policy if exists "feedback attachments insert own folder" on storage.objects;
create policy "feedback attachments insert own folder" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'feedback-attachments'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "feedback attachments delete own" on storage.objects;
create policy "feedback attachments delete own" on storage.objects for delete to authenticated
  using (
    bucket_id = 'feedback-attachments'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

comment on table public.feedback is
  'Authenticated SmartPark feedback. Users read/insert their own rows; admins manage status and responses.';

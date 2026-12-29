-- Tafheem-ul-Islam Trust: complete backend schema.
-- Public visitors can only read non-archived gallery items and partners.
-- Form submissions are written by the `submit-form` Edge Function (service role).
-- Everything else needs a signed-in user listed in public.admins.

create schema if not exists private;
grant usage on schema private to anon, authenticated, service_role;

-- ---------------------------------------------------------------- admins
create table public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Security definer so policies can check admin status without recursing into
-- the RLS of public.admins.
create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins where user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to anon, authenticated, service_role;

-- ---------------------------------------------------------------- content
create table public.gallery_items (
  id          uuid primary key default gen_random_uuid(),
  file_path   text not null,
  caption     text not null,
  category    text not null,
  media_type  text not null default 'image' check (media_type in ('image', 'video', 'pdf')),
  sort_order  integer not null default 0,
  is_archived boolean not null default false,
  created_at  timestamptz not null default now()
);
create index gallery_items_listing_idx
  on public.gallery_items (sort_order, created_at desc) where not is_archived;

create table public.partners (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text not null default '',
  photo_path  text not null,
  is_archived boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- submissions
create table public.donations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  phone       text not null,
  email       text not null,
  is_archived boolean not null default false,
  created_at  timestamptz not null default now()
);
create index donations_created_at_idx on public.donations (created_at desc);

create table public.contact_messages (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  email       text not null,
  subject     text not null,
  message     text not null,
  is_archived boolean not null default false,
  created_at  timestamptz not null default now()
);
create index contact_messages_created_at_idx on public.contact_messages (created_at desc);

create table public.offline_donations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  phone         text not null,
  amount        numeric(12, 2) not null check (amount >= 0),
  purpose       text not null,
  donation_date date not null,
  address       text not null default '',
  is_archived   boolean not null default false,
  created_at    timestamptz not null default now()
);
create index offline_donations_created_at_idx on public.offline_donations (created_at desc);

-- Used only by the Edge Function to throttle form spam. Holds a salted hash,
-- never the raw IP address.
create table public.form_rate_limits (
  id         bigint generated always as identity primary key,
  ip_hash    text not null,
  created_at timestamptz not null default now()
);
create index form_rate_limits_lookup_idx on public.form_rate_limits (ip_hash, created_at desc);

-- ---------------------------------------------------------------- privileges
-- Start from nothing, then grant exactly what each role needs.
revoke all on public.admins, public.gallery_items, public.partners, public.donations,
  public.contact_messages, public.offline_donations, public.form_rate_limits
  from anon, authenticated;

grant select on public.gallery_items, public.partners to anon;
grant select on public.admins to authenticated;
grant select, insert, update, delete
  on public.gallery_items, public.partners, public.donations,
     public.contact_messages, public.offline_donations
  to authenticated;
grant all on public.admins, public.gallery_items, public.partners, public.donations,
  public.contact_messages, public.offline_donations, public.form_rate_limits
  to service_role;

-- ---------------------------------------------------------------- row level security
alter table public.admins            enable row level security;
alter table public.gallery_items     enable row level security;
alter table public.partners          enable row level security;
alter table public.donations         enable row level security;
alter table public.contact_messages  enable row level security;
alter table public.offline_donations enable row level security;
alter table public.form_rate_limits  enable row level security; -- no policies: service role only

create policy "Users can see their own admin row" on public.admins
  for select to authenticated using (user_id = (select auth.uid()));

create policy "Visitors read active gallery items" on public.gallery_items
  for select to anon using (not is_archived);
create policy "Visitors read active partners" on public.partners
  for select to anon using (not is_archived);

create policy "Admins manage gallery items" on public.gallery_items
  for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Admins manage partners" on public.partners
  for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Admins manage donations" on public.donations
  for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Admins manage contact messages" on public.contact_messages
  for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Admins manage offline donations" on public.offline_donations
  for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------- storage
-- Public buckets serve files by URL without a policy; only admins can list,
-- upload, replace or delete. 50 MB is the free-plan per-file maximum.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('gallery-images', 'gallery-images', true, 52428800, array['image/*', 'application/pdf']),
  ('gallery-videos', 'gallery-videos', true, 52428800, array['video/*']),
  ('partner-photos', 'partner-photos', true, 10485760, array['image/*'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "Admins read site media" on storage.objects
  for select to authenticated
  using (bucket_id in ('gallery-images', 'gallery-videos', 'partner-photos') and (select private.is_admin()));
create policy "Admins upload site media" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('gallery-images', 'gallery-videos', 'partner-photos') and (select private.is_admin()));
create policy "Admins update site media" on storage.objects
  for update to authenticated
  using (bucket_id in ('gallery-images', 'gallery-videos', 'partner-photos') and (select private.is_admin()))
  with check (bucket_id in ('gallery-images', 'gallery-videos', 'partner-photos') and (select private.is_admin()));
create policy "Admins delete site media" on storage.objects
  for delete to authenticated
  using (bucket_id in ('gallery-images', 'gallery-videos', 'partner-photos') and (select private.is_admin()));

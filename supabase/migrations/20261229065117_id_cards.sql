-- Partner ID cards. Ages and home addresses are personal data, so unlike the
-- partners table nothing here is readable by visitors, and photos sit in a
-- private bucket that only admins can open.

create table public.id_cards (
  id          uuid primary key default gen_random_uuid(),
  card_no     bigint generated always as identity unique,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  age         smallint not null check (age between 1 and 120),
  address     text not null check (char_length(btrim(address)) between 1 and 160),
  photo_path  text not null,
  issued_on   date not null default (now() at time zone 'Asia/Kolkata')::date,
  is_archived boolean not null default false,
  created_at  timestamptz not null default now()
);

revoke all on public.id_cards from anon, authenticated;
grant select, insert, update, delete on public.id_cards to authenticated;
grant all on public.id_cards to service_role;

alter table public.id_cards enable row level security;
create policy "Admins manage ID cards" on public.id_cards
  for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('id-card-photos', 'id-card-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "Admins read ID card photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'id-card-photos' and (select private.is_admin()));
create policy "Admins upload ID card photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'id-card-photos' and (select private.is_admin()));
create policy "Admins delete ID card photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'id-card-photos' and (select private.is_admin()));

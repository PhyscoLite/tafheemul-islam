-- The one-sided ID card prints a contact number and no age.
-- Cards made before this keep their age and have no number until an admin adds one.
alter table public.id_cards
  add column phone text check (phone ~ '^[+]?[0-9 -]{10,17}$'),
  alter column age drop not null;

-- Small images only admins may see. The row named 'signature' is printed on ID cards and
-- receipts; it lives here because the repository and the site's own files are public.
create table public.admin_files (
  name       text primary key,
  data_url   text not null check (data_url like 'data:image/%' and char_length(data_url) <= 200000),
  updated_at timestamptz not null default now()
);

revoke all on public.admin_files from anon, authenticated;
grant select on public.admin_files to authenticated;
grant all on public.admin_files to service_role;

alter table public.admin_files enable row level security;
create policy "Admins read admin files" on public.admin_files
  for select to authenticated using ((select private.is_admin()));

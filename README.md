# Tafheem-ul-Islam Trust website

React + Vite + Tailwind site, hosted on Vercel, with Supabase as the whole backend.

| Part | Where |
| --- | --- |
| Pages and admin panel (`/admin`) | `src/` |
| Tables, access rules, storage buckets | `supabase/migrations/` |
| Donor and contact forms, emails | `supabase/functions/submit-form/` |

## Run locally

    npm install
    npm run dev

`.env` holds the public Supabase URL and key. `npm run build` type-checks and builds into `dist/`.

## Supabase setup

Steps 1 and 2 are done on the live project (`hqdwjracjvqujyemgsxd`).

1. Apply `supabase/migrations/`, then `supabase/seed.sql` (gallery and partner rows; the media files
   themselves are in the storage buckets).
2. Deploy the `submit-form` function with JWT verification off.
3. Edge Functions -> Secrets: set `GMAIL_USER` and `GMAIL_APP_PASSWORD` (a Google App Password,
   not the normal Gmail password). Optional: `NOTIFY_EMAIL` to send notifications elsewhere.
   Without these, submissions are still saved but no email goes out.
4. Authentication -> Users: add the admin, then make them an admin in the SQL editor:

       insert into public.admins (user_id)
       select id from auth.users where email = 'THE_ADMIN_EMAIL';

5. Authentication -> Sign In / Providers: turn off "Allow new users to sign up".

## Old records

The 44 records that existed on 29 December 2026 are already in the new database. If the old site
receives more before the domain moves, run this again: it skips what is already there.

`npm run import-old-records` copies donors, contact messages and offline donations from the old
Railway database. It asks for the old and new admin logins. The backup it writes to
`old-site-backup/` contains personal data and is git-ignored.

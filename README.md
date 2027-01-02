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
   themselves are on Cloudinary).
2. Deploy the `submit-form` function with JWT verification off.
3. Edge Functions -> Secrets: set `GMAIL_USER` and `GMAIL_APP_PASSWORD` (a Google App Password,
   not the normal Gmail password). Optional: `NOTIFY_EMAIL` to send notifications elsewhere.
   Without these, submissions are still saved but no email goes out.
4. Authentication -> Users: add the admin, then make them an admin in the SQL editor:

       insert into public.admins (user_id)
       select id from auth.users where email = 'THE_ADMIN_EMAIL';

5. Authentication -> Sign In / Providers: turn off "Allow new users to sign up".

## Media

New photos, videos and PDFs go from the admin's browser straight to Cloudinary. The `media` Edge
Function signs each upload and delete, for admins only, so the API secret never reaches the browser.
It needs one secret in Supabase (Edge Functions -> Secrets):

    CLOUDINARY_URL=cloudinary://<api key>:<api secret>@<cloud name>

Never put it in `.env` or Vercel. For PDFs, also turn on "Allow delivery of PDF and ZIP files" in
Cloudinary's Security settings. The gallery and partner files from before this
change were copied to Cloudinary on 29 December 2026; the Supabase buckets keep the old copies as a
backup. A bare file name in a row still opens from its bucket. The logo, home photo, icon and donation
QR code are in the `tafheemul-islam/site` folder on Cloudinary: do not delete them there.

## ID cards

Admin panel -> ID Cards. Name, residence, contact number and photo make a one-sided card (4 x 3 inches, 101.6 x 76.2 mm), saved in
`public.id_cards` and downloadable as a PDF at any time. The design is in `src/lib/idCard.ts`; the
preview and the PDF are drawn by the same code. The bank accounts and the donation QR code on it are in
`src/lib/donation.ts`; the Donate page takes the accounts from there too. Photos are private on Cloudinary
(the first ones are in the private `id-card-photos` bucket), and only admins can open them.

The signature and rubber stamp on ID cards and Offline Records receipts are the `signature` and `stamp`
rows of `public.admin_files` (transparent PNGs as data URLs). Only admins can read them. Never add them
to this repository or to the site's files: both are public.

## Old records

The 44 records that existed on 29 December 2026 are already in the new database. If the old site
receives more before the domain moves, run this again: it skips what is already there.

`npm run import-old-records` copies donors, contact messages and offline donations from the old
Railway database. It asks for the old and new admin logins. The backup it writes to
`old-site-backup/` contains personal data and is git-ignored.

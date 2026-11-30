# KidneyMate HR & Workforce Management Platform

One Next.js 16 codebase that serves two portals, backed by Supabase (Postgres, Auth, RLS):

- **Admin portal** on `admin.*` hosts: email + password, then mandatory TOTP.
- **Staff portal** on every other host: username + password.

`proxy.ts` maps `admin.*` to `/admin/*` and everything else to `/staff/*`. A path from the other portal answers 404.

Phases 1 (foundation), 2 (HR management) and 3 (availability and attendance) are built. See [docs/checklist.md](docs/checklist.md) for what is verified and what is still to come.

## Prerequisites

- Node 24
- Docker (Supabase runs its services in containers). The startup disk needs a few GB free for the images and database volume.
- [Supabase CLI](https://supabase.com/docs/guides/cli)

## Local setup

```bash
npm ci
supabase start          # applies supabase/migrations and supabase/seed.sql
supabase status         # prints the API URL, anon key and service-role key
```

This project does **not** use Supabase's default ports. They are set in `supabase/config.toml`: API `55321`, database `55322`, Studio `55323`, Inbucket `55324`. Use those when you read `supabase status`.

Create `.env.local` (gitignored) with:

```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key from supabase status>
SUPABASE_SERVICE_ROLE_KEY=<service_role key from supabase status>
NEXT_PUBLIC_ADMIN_ORIGIN=http://admin.localhost:3000
NEXT_PUBLIC_STAFF_ORIGIN=http://staff.localhost:3000
```

Then start the app and open the two portals:

```bash
npm run dev
```

- Admin: http://admin.localhost:3000
- Staff: http://staff.localhost:3000

`*.localhost` resolves to your own machine in current browsers, so no hosts-file edits are needed.

### Sign-up settings in `supabase/config.toml`

Public registration is blocked by `[auth] enable_signup = false`. `[auth.email] enable_signup` must stay `true` locally: in the local Supabase it switches the whole email provider on or off, and with it off nobody can sign in with a password, including the seeded accounts. Accounts are only ever created with the service-role key (`supabase/seed.sql`, `npm run admin:create`, and later the admin portal).

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3000 |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests (Vitest) |
| `npm run test:integration` | Integration tests against the local Supabase |
| `npm run test:db` | pgTAP database tests (`supabase test db`). If the CLI can't mount the project into Docker (for example from an external volume), run the files with `psql` instead; see below. |
| `npm run test:e2e` | Playwright end-to-end tests. It builds and starts the app itself on port 3000, so stop any dev server first, or run it on another port (see below). Run `npx playwright install chromium` once beforehand. |
| `npm run db:types` | Regenerate `lib/database.types.ts` from the local database after a migration. |
| `npm run admin:create` | Create an administrator account (see below) |

To run the end-to-end tests beside a dev server on port 3000, give the build and the server another port, and matching origins:

```bash
PORT=3200 NEXT_PUBLIC_STAFF_ORIGIN=http://staff.localhost:3200 NEXT_PUBLIC_ADMIN_ORIGIN=http://admin.localhost:3200 npx playwright test
```

Running the pgTAP files without the CLI:

```bash
DB=postgresql://postgres:postgres@127.0.0.1:55322/postgres
psql $DB -qc "create extension if not exists pgtap with schema extensions"
for f in supabase/tests/*.sql; do PGOPTIONS="-c search_path=public,extensions" psql $DB -q -f "$f"; done
psql $DB -qc "drop extension pgtap"
```

Look for `not ok` or `ERROR` in the output.

The integration, database and end-to-end tests all use the same local database. The integration and end-to-end helpers that use the service-role key refuse to run unless `NEXT_PUBLIC_SUPABASE_URL` points at `127.0.0.1` or `localhost`. The end-to-end tests remove what they create, except audit rows: e2e and integration runs leave `audit_log` rows in the local database, because the audit log is append-only by design.

## Local test accounts

Created by `supabase/seed.sql`. The passwords and the admin's TOTP secret are defined in that file; they are development-only values.

| Portal | Sign in with | Account | State |
| --- | --- | --- | --- |
| Admin | `admin@kidneymate.test` | Administrator | Active, TOTP already enrolled |
| Staff | username `JohnSmith` (case-insensitive) | Employee, John Smith | Active |
| Staff | username `JaneDoe` | Employee, Jane Doe | Suspended (sign-in is refused) |

To get past the admin's two-step prompt, generate a code from the TOTP secret in `supabase/seed.sql` with any authenticator app (SHA-1, 6 digits, 30 s).

## Phase 2: HR management

The admin portal gains an **Employees** directory (search; filter by status and department), a profile per employee (Personal, Employment, Documents, Offers, Account and, while onboarding, Onboarding tabs), and **Settings → Templates** and **Integrations**.

- **Creating an employee** sends an activation link (valid 72 hours, single use). The employee opens `/activate`, confirms their username and chooses a password, then completes onboarding (details and a resume) for the admin to approve or send back with corrections.
- **Account actions** on the Account tab: resend the activation link, send a password reset link (valid 1 hour), suspend, restore and archive.
- **Documents** are uploaded straight to private storage through signed URLs and downloaded through `/api/documents/<versionId>`. Each upload is an immutable version.
- **Offer letters** are written from a template (Settings → Templates), previewed, issued as a PDF and answered by the employee from their Profile.

### Email with Resend

Email is optional. To turn it on:

1. Create an API key at [resend.com](https://resend.com) and set `RESEND_API_KEY`.
2. Verify your sending domain in Resend.
3. Set `RESEND_FROM` to an address on that domain, for example `KidneyMate <hr@yourdomain>`.

Settings → Integrations shows whether email is configured.

Separately from email, `APP_ENCRYPTION_KEY` is **required** (see [Environment](#environment-variables-hosted)).

**When Resend isn't configured**, nothing is lost: the activation, password reset and offer links are shown to the admin in a "copy this link and send it privately" notice instead of being emailed. The same happens when the send **fails** after the link was issued (the notice then says "The email couldn't be sent"), so a link is never lost. The end-to-end tests run without Resend.

### Storage buckets

Migrations create two private buckets, so there is nothing to set up by hand: `hr-documents` (10 MB; PDF, Word, PNG, JPEG) and `avatars` (2 MB; PNG, JPEG). They have no policies for browser clients; every read and write goes through the server or a short-lived signed URL.

### Database types

After changing a migration, regenerate the typed client with `npm run db:types` (it runs `supabase gen types` against the local database and rewrites `lib/database.types.ts`).

## Phase 3: availability and attendance

Staff submit availability windows on **Availability**; an admin approves, rejects or asks for changes under **Approvals**. Staff clock on, break and clock off on **Attendance**; the open shift lives in the database, so any device shows the same state.

### Attendance rules

Set under Settings (Attendance rules). Defaults: clock-on and clock-off within 30 minutes of the approved window, net duration within 60 minutes of the scheduled time, an optional absolute range (off by default), and a missing clock-off flagged 120 minutes after the window ends (14 hours when there is no window). Outside the clock-on or clock-off tolerance the person is asked for a reason. After a clock-off, the day is evaluated: a day inside every rule is **auto-approved**; any other day goes to the admin's **Approvals** queue. Corrections keep the original punch and require a reason.

### Cron secret and scheduled jobs

`POST` (or `GET`) `/api/cron/attendance` re-evaluates every day flagged for evaluation. It needs `Authorization: Bearer <CRON_SECRET>` and answers 401 otherwise or when `CRON_SECRET` is not set. Set `CRON_SECRET` to a random string (for example `openssl rand -base64 32`) and have your host's scheduler call the endpoint, for example every 10 minutes.

The migration `20261202000400_phase3_jobs.sql` also schedules `flag_missing_clock_offs()` every 10 minutes with **pg_cron**. pg_cron is enabled by the migration on the local stack; on a hosted Supabase project, enable the **pg_cron** extension (Database, Extensions) before `supabase db push`. The end-to-end run sets its own `CRON_SECRET` through the Playwright web server.

## Creating an administrator

```bash
npm run admin:create
```

The script asks for an email, full name and password (14 characters or more, not containing the name), then creates the auth user and the admin profile through the service-role key from `.env.local`. The new admin enrols an authenticator app the first time they sign in (the `/mfa` page shows a QR code and setup key).

## Environment variables (hosted)

See `.env.example` for the full list. Two need care:

- **`APP_ENCRYPTION_KEY` is required.** Use a random secret of at least 32 characters, for example `openssl rand -base64 48`. It is the HMAC key that signs upload and offer-issue requests; without it, uploads and offer issue fail. Rotating it invalidates uploads in progress (they expire after 15 minutes anyway).
- **`RESEND_API_KEY` / `RESEND_FROM`** are optional (see "Email with Resend").

## Hosted Supabase settings (production)

`supabase/config.toml` only configures the local stack. On the hosted project, set these in the Supabase dashboard before anyone signs in:

- **Authentication → Sign In / Providers:** turn off **Allow new users to sign up**. Keep the **Email** provider enabled: password sign-in needs it. Accounts are created already confirmed by the service-role key (`email_confirm: true`), so no confirmation email is involved.
- **Authentication → Sessions / JWT:** JWT expiry **600** seconds.
- **Authentication → Multi-Factor:** **TOTP (app authenticator)** enabled.
- **Authentication → Passwords:** minimum password length **12**. `npm run admin:create` enforces 14 for administrators on top of this. Passwords are at most **72 bytes** (the bcrypt limit); the app refuses longer ones with "Use a shorter password." before a link is spent. **Password requirements** (required character types) must stay **none**, and **leaked-password protection** must stay **off**. Otherwise Supabase can reject a password after the activation or reset link has been consumed, which burns the link.
- **Initial passwords:** a new employee's account is created with their username as the password, banned until activation. If the project rejects that (`weak_password`), the account is created with **no password** and stays banned; activation then sets the password without checking the initial one. Verify this on the first hosted deploy by creating a test employee and activating it.
- **Session revocation:** the `revoke_user_sessions` function (used by suspend and archive) deletes rows from `auth.sessions` and `auth.refresh_tokens`, so the `postgres` role needs DELETE on both. Check on the first deploy: suspend a test employee who is signed in, and confirm their next request is refused.
- **Authentication → URL Configuration:** Site URL `https://staff.<your domain>`; redirect URLs `https://admin.<your domain>/**` and `https://staff.<your domain>/**`.

Never against the hosted project:

- **`supabase/seed.sql` must never run there.** It creates accounts with published development passwords and a published TOTP secret. Apply migrations with `supabase db push`, which does not seed; never `supabase db reset --linked`.
- **`supabase test db` must never target it** (no `--linked`, no `--db-url` pointing at it). The pgTAP files create and delete users and rows. The same goes for `npm run test:integration` and `npm run test:e2e`, which refuse a non-local `NEXT_PUBLIC_SUPABASE_URL`.

### Runbook: "already exists" after a failed create

If creating an employee fails part-way, an orphan auth user can be left behind, and creating that employee again reports that an account with that email already exists. Remove the orphan in the Supabase dashboard under **Authentication → Users**, then create the employee again.

### Recovering an administrator's lost authenticator

If an admin loses the device with their authenticator app, another person with access to the Supabase dashboard removes the TOTP factor in **SQL Editor**. Look up the user id first, then delete their factors:

```sql
select id, email from auth.users where email = 'admin@example.com';

delete from auth.mfa_factors where user_id = '<that id>';
```

At their next sign-in the admin's password step leads to `/mfa`, which shows a new QR code and setup key to enrol a new authenticator. Check the email before deleting: removing an admin's factor lets anyone with their password enrol one.

## Documentation

- [Requirements](docs/requirements.md)
- [Platform design](docs/superpowers/specs/2026-11-30-kidneymate-hr-platform-design.md)
- [Phase 1 implementation plan](docs/superpowers/plans/2026-11-30-phase-1-foundation.md)
- [Phase 2 implementation plan](docs/superpowers/plans/2026-11-30-phase-2-hr-management.md)
- [Implementation checklist and test results](docs/checklist.md)

# KidneyMate HR & Workforce Management Platform

One Next.js 16 codebase that serves two portals, backed by Supabase (Postgres, Auth, RLS):

- **Admin portal** on `admin.*` hosts: email + password, then mandatory TOTP.
- **Staff portal** on every other host: username + password.

`proxy.ts` maps `admin.*` to `/admin/*` and everything else to `/staff/*`. A path from the other portal answers 404.

Phase 1 (foundation) is built. See [docs/checklist.md](docs/checklist.md) for what is verified and what is still to come.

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
| `npm run test:e2e` | Playwright end-to-end tests. It builds and starts the app itself on port 3000, so stop any dev server first. Run `npx playwright install chromium` once beforehand. |
| `npm run admin:create` | Create an administrator account (see below) |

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

## Creating an administrator

```bash
npm run admin:create
```

The script asks for an email, full name and password (14 characters or more, not containing the name), then creates the auth user and the admin profile through the service-role key from `.env.local`. The new admin enrols an authenticator app the first time they sign in (the `/mfa` page shows a QR code and setup key).

## Hosted Supabase settings (production)

`supabase/config.toml` only configures the local stack. On the hosted project, set these in the Supabase dashboard before anyone signs in:

- **Authentication → Sign In / Providers:** turn off **Allow new users to sign up**. Keep the **Email** provider enabled: password sign-in needs it. Accounts are created already confirmed by the service-role key (`email_confirm: true`), so no confirmation email is involved.
- **Authentication → Sessions / JWT:** JWT expiry **600** seconds.
- **Authentication → Multi-Factor:** **TOTP (app authenticator)** enabled.
- **Authentication → Passwords:** minimum password length **12**. `npm run admin:create` enforces 14 for administrators on top of this.
- **Authentication → URL Configuration:** Site URL `https://staff.<your domain>`; redirect URLs `https://admin.<your domain>/**` and `https://staff.<your domain>/**`.

Never against the hosted project:

- **`supabase/seed.sql` must never run there.** It creates accounts with published development passwords and a published TOTP secret. Apply migrations with `supabase db push`, which does not seed; never `supabase db reset --linked`.
- **`supabase test db` must never target it** (no `--linked`, no `--db-url` pointing at it). The pgTAP files create and delete users and rows. The same goes for `npm run test:integration` and `npm run test:e2e`, which refuse a non-local `NEXT_PUBLIC_SUPABASE_URL`.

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
- [Implementation checklist and test results](docs/checklist.md)

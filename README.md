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

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3000 |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests (Vitest) |
| `npm run test:integration` | Integration tests against the local Supabase |
| `npm run test:db` | pgTAP database tests (`supabase test db`) |
| `npm run test:e2e` | Playwright end-to-end tests. It builds and starts the app itself on port 3000, so stop any dev server first. Run `npx playwright install chromium` once beforehand. |
| `npm run admin:create` | Create an administrator account (see below) |

The integration, database and end-to-end tests all use the same local database. The end-to-end tests remove what they create, except audit rows: e2e and integration runs leave `audit_log` rows in the local database, because the audit log is append-only by design.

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

## Documentation

- [Requirements](docs/requirements.md)
- [Platform design](docs/superpowers/specs/2026-11-30-kidneymate-hr-platform-design.md)
- [Phase 1 implementation plan](docs/superpowers/plans/2026-11-30-phase-1-foundation.md)
- [Implementation checklist and test results](docs/checklist.md)

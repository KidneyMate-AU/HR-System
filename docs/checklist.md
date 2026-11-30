# Implementation checklist

Items follow the phases in section 25 of [requirements.md](requirements.md). A ticked item names the test files that exercise it. Nothing is ticked on the strength of manual use alone.

## Phase 1 — Foundation

- [x] **Project structure.** One Next.js 16 app serving two portals; `proxy.ts` maps `admin.*` to `/admin/*` and other hosts to `/staff/*`.
  Verified by `tests/unit/portal.test.ts` (host resolution, rewrite, idle decision, loopback-only `X-Forwarded-Host`) and `e2e/portal-isolation.spec.ts` (cross-portal paths answer 404, no shared session).
- [x] **Database architecture.** Foundation schema with RLS on every table, security-definer helpers, audit trigger and rate-limit table.
  Verified by `supabase/tests/001_rls.sql`, `supabase/tests/002_rate_limit.sql`, `supabase/tests/003_grants.sql` (anon has no table, sequence or function privileges; default privileges keep new objects closed; no self-promotion; `audit_log` not writable; `set_display_tz` refused for a suspended user), `tests/integration/settings-actions.test.ts` and `tests/integration/bootstrap.test.ts`.
- [x] **Authentication and authorisation.**
  - Staff username sign-in, case-insensitive and trimmed, suspended accounts refused with the generic error, throttled (per-IP key from `x-nf-client-connection-ip`, then `x-forwarded-for`): `tests/integration/auth-actions.test.ts`, `tests/unit/username.test.ts`, `tests/unit/guard-decision.test.ts`, `tests/unit/client-ip.test.ts`, `e2e/staff-auth.spec.ts`.
  - Staff sign-out from Profile, and an account suspended mid-session being signed out on its next request with the "can't sign in here" notice: `e2e/staff-auth.spec.ts`.
  - Persistent staff session (cookie of 30 days, host-only): `tests/unit/cookie-options.test.ts`, `e2e/staff-auth.spec.ts`.
  - Admin email sign-in with mandatory TOTP, `/mfa` gate, QR enrolment for an admin without a factor: `e2e/admin-auth.spec.ts`.
  - Admin 12 hour idle timeout, including a missing activity cookie; the proxy's redirect carries the no-store headers from `@supabase/ssr`: `tests/unit/portal.test.ts`, `tests/unit/response-headers.test.ts`, `e2e/admin-auth.spec.ts`.
  - Administrator bootstrap CLI logic: `tests/integration/bootstrap.test.ts`.
- [x] **Shared design system.** Design tokens, branding, shadcn components.
  Verified only in part: `tests/unit/branding.test.ts`. The visual result is exercised by the end-to-end specs on desktop and Pixel 7 viewports, but there are no visual regression tests.
- [x] **Admin and employee portal layouts.** Admin shell with Overview and Settings (Organisation, Departments); staff shell with Home and Profile.
  Verified by `tests/unit/nav-config.test.ts`, `tests/unit/settings-schema.test.ts`, `tests/unit/zones.test.ts`, `e2e/admin-auth.spec.ts` (Overview, organisation name persists, department add and duplicate refusal) and `e2e/staff-auth.spec.ts` (Home, Profile).

Not covered by an automated test in Phase 1: the Staff Profile display time zone edit through the browser (covered at the action level in `tests/integration/settings-actions.test.ts`), department rename and archive through the browser (action level only; argument validation in `tests/unit/settings-schema.test.ts`), the admin Overview setup-status rows, and the error boundaries and "couldn't sign you in right now" message (checked by hand once against a deliberately broken local database, not by a committed test).

## Phase 2 — HR management

- [ ] Employee accounts
- [ ] Employee onboarding
- [ ] Employee directory and profiles
- [ ] Private document storage
- [ ] Offer letter generation and email delivery

## Phase 3 — Availability and attendance

- [ ] Availability submission and approvals
- [ ] Attendance state machine
- [ ] Persistent timers
- [ ] Break tracking
- [ ] Approval rules
- [ ] Attendance exceptions and corrections

## Phase 4 — Workforce operations

- [ ] Daily work updates
- [ ] Google Drive integration
- [ ] Task management
- [ ] Employee requests
- [ ] Notifications

## Phase 5 — Reporting and deployment

- [ ] Admin dashboard
- [ ] Workforce reports
- [ ] CSV exports and historical imports
- [ ] Discord integration
- [ ] Security testing
- [ ] Cloud deployment
- [ ] Production documentation

## Integrations

| Integration | Status |
| --- | --- |
| Google Drive | Awaiting configuration (not started; Phase 4) |
| Resend (email) | Awaiting configuration (not started; Phase 2) |
| Discord | Awaiting configuration (not started; Phase 5) |

None of these has been built or verified, and no credentials exist for them.

## Phase 1 test results

Run on 2026-11-30 against the local Supabase (API port 55321, database port 55322).

| Command | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm run typecheck` | clean |
| `npm test` | 12 files, 79 tests passed |
| `npm run test:integration` | 3 files, 14 tests passed |
| pgTAP (`supabase/tests/*.sql`) | 4 files, 45 assertions passed, run with `psql` (see below) |
| `npm run test:e2e` | 40 tests passed (20 specs on `chromium` desktop, 20 on `mobile` Pixel 7; `workers: 1`) |
| `npm run build` | clean |

End-to-end specs: `e2e/staff-auth.spec.ts` (8), `e2e/admin-auth.spec.ts` (7), `e2e/portal-isolation.spec.ts` (5), each run on both projects.

The pgTAP files were not run with `supabase test db`: on this machine the checkout lives on an external volume (`/Volumes/Jarvis`) that Docker cannot mount, so the CLI's test runner (and `supabase db reset`) fail before running anything. They were run against the same local database with `psql` instead, one file at a time in order (`000_helpers` first), after `create extension pgtap with schema extensions` and with `search_path=public,extensions`; the extension was dropped afterwards. Every file reported only `ok` lines and no `ERROR`. The README shows the commands. The hardening migration `20261130000200_phase1_hardening.sql` was likewise applied with `psql` and recorded in `supabase_migrations.schema_migrations`.

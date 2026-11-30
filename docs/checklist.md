# Implementation checklist

Items follow the phases in section 25 of [requirements.md](requirements.md). A ticked item names the test files that exercise it. Nothing is ticked on the strength of manual use alone.

## Phase 1 — Foundation

- [x] **Project structure.** One Next.js 16 app serving two portals; `proxy.ts` maps `admin.*` to `/admin/*` and other hosts to `/staff/*`.
  Verified by `tests/unit/portal.test.ts` (host resolution, rewrite, idle decision, loopback-only `X-Forwarded-Host`) and `e2e/portal-isolation.spec.ts` (cross-portal paths answer 404, no shared session).
- [x] **Database architecture.** Foundation schema with RLS on every table, security-definer helpers, audit trigger and rate-limit table.
  Verified by `supabase/tests/001_rls.sql`, `supabase/tests/002_rate_limit.sql`, `tests/integration/settings-actions.test.ts` and `tests/integration/bootstrap.test.ts`.
- [x] **Authentication and authorisation.**
  - Staff username sign-in, case-insensitive and trimmed, suspended accounts refused with the generic error, throttled: `tests/integration/auth-actions.test.ts`, `tests/unit/username.test.ts`, `tests/unit/guard-decision.test.ts`, `e2e/staff-auth.spec.ts`.
  - Persistent staff session (cookie of 30 days, host-only): `tests/unit/cookie-options.test.ts`, `e2e/staff-auth.spec.ts`.
  - Admin email sign-in with mandatory TOTP, `/mfa` gate, QR enrolment for an admin without a factor: `e2e/admin-auth.spec.ts`.
  - Admin 12 hour idle timeout, including a missing activity cookie: `tests/unit/portal.test.ts`, `e2e/admin-auth.spec.ts`.
  - Administrator bootstrap CLI logic: `tests/integration/bootstrap.test.ts`.
- [x] **Shared design system.** Design tokens, branding, shadcn components.
  Verified only in part: `tests/unit/branding.test.ts`. The visual result is exercised by the end-to-end specs on desktop and Pixel 7 viewports, but there are no visual regression tests.
- [x] **Admin and employee portal layouts.** Admin shell with Overview and Settings (Organisation, Departments); staff shell with Home and Profile.
  Verified by `tests/unit/nav-config.test.ts`, `tests/unit/settings-schema.test.ts`, `tests/unit/zones.test.ts`, `e2e/admin-auth.spec.ts` (Overview, organisation name persists, department add and duplicate refusal) and `e2e/staff-auth.spec.ts` (Home, Profile).

Not covered by an automated test in Phase 1: the Staff Profile display time zone edit through the browser (covered at the action level in `tests/integration/settings-actions.test.ts`), department rename and archive through the browser (action level only), and the admin Overview setup-status rows.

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
| `npm test` | 9 files, 53 tests passed |
| `npm run test:integration` | 3 files, 13 tests passed |
| `supabase test db` | 3 files, 27 assertions passed |
| `npm run test:e2e` | 36 tests passed (18 specs on `chromium` desktop, 18 on `mobile` Pixel 7; `workers: 1`) |

End-to-end specs: `e2e/staff-auth.spec.ts` (6), `e2e/admin-auth.spec.ts` (7), `e2e/portal-isolation.spec.ts` (5), each run on both projects.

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

- [x] **Employee accounts.** Create, activate (token plus username), admin-issued password reset, resend activation, suspend, restore, archive; one-time links with a copy-link fallback.
  Verified by `tests/unit/tokens.test.ts`, `tests/unit/employee-schema.test.ts`, `tests/unit/employee-create-retry.test.ts`, `tests/unit/password-policy.test.ts`, `tests/integration/tokens.test.ts`, `tests/integration/employee-accounts.test.ts`, `tests/integration/activation.test.ts`, `e2e/phase2-activation.spec.ts` and `e2e/phase2-employees.spec.ts` (create shows Invited and the link, suspend signs the open session out and refuses sign-in, restore, archive).
- [x] **Employee onboarding.** Stepper with autosave, resume required, submit, admin corrections or approval.
  Verified by `tests/unit/onboarding-schema.test.ts` and `e2e/phase2-onboarding-offer.spec.ts` (activate, details, upload, submit banner, corrections, resubmit, approve).
  Not reachable by a test: the "Complete the required fields and upload your resume before submitting." message. The Documents step's Continue button stays disabled until a resume exists, so the Review step can't be reached without one. The e2e asserts the disabled button and its hint instead.
- [x] **Employee directory and profiles.** Search, status and department filters, tabbed admin profile, staff self-service personal details.
  Verified by `tests/unit/employee-queries.test.ts`, `tests/unit/employee-schema.test.ts`, `tests/unit/nav-config.test.ts`, `tests/integration/employee-accounts.test.ts` and `e2e/phase2-employees.spec.ts` (search, archived filter).
- [x] **Private document storage.** Private buckets, signed-URL upload with progress, immutable versions, access-checked downloads.
  Verified by `tests/unit/document-rules.test.ts`, `tests/integration/documents.test.ts`, `supabase/tests/004_phase2_rls.sql`, `supabase/tests/005_phase2_integrity.sql` and `e2e/phase2-onboarding-offer.spec.ts` (resume upload, disallowed `.exe` refused).
- [x] **Offer letter generation and email delivery.** Templates, editor, preview, PDF, issue, employee accept or decline, answered offers frozen.
  Verified by `tests/unit/offer-markdown.test.ts`, `tests/unit/offer-merge.test.ts`, `tests/unit/offer-pdf.test.ts`, `tests/unit/email-merge.test.ts`, `tests/unit/email-send.test.ts`, `tests/integration/offers.test.ts`, `tests/integration/template-actions.test.ts` and `e2e/phase2-onboarding-offer.spec.ts` (issue, employee accepts, admin sees Accepted). Email sending itself runs against Resend only when configured; it is unit-tested with a stubbed client, never sent in a test.
- [x] **Settings: Templates, Integrations and logo.** Offer and email templates, integration status, organisation logo.
  Verified at action level by `tests/integration/template-actions.test.ts` (email templates, organisation logo) and `tests/integration/offers.test.ts` (offer templates); the integration status rows by `tests/unit/email-send.test.ts`.

Not covered by an automated test in Phase 2: the Settings Templates and Integrations pages and the logo upload through the browser (action level only), the avatar upload through the browser, and the email-sent path with a real Resend account.

## Phase 3 — Availability and attendance

- [x] **Availability submission and approvals.** Weekly windows in the person's time zone, admin approve, reject or request changes, approved availability stays active until replaced.
  Verified by `tests/unit/availability-schema.test.ts`, `tests/unit/work-date.test.ts`, `supabase/tests/007_availability.sql` and `e2e/phase3-attendance.spec.ts` (submit a week, admin approves it from Approvals).
- [x] **Attendance state machine, persistent timers and break tracking.** One open shift per person, idempotent punches, state kept in the database so a second device sees it.
  Verified by `supabase/tests/008_attendance.sql` and `e2e/phase3-attendance.spec.ts` (double-clicked Clock On makes one shift; start and end break, clock off; a second signed-in device sees the open shift and the break).
- [x] **Approval rules.** Clock-on and clock-off tolerance, duration, optional absolute range, coverage, missing clock-off; on-time days auto-approve, the rest go to review.
  Verified by `tests/unit/attendance-rules.test.ts`, `tests/integration/attendance-evaluate.test.ts`, `supabase/tests/009_phase3_jobs.sql` and `e2e/phase3-attendance.spec.ts` (the evaluation endpoint requires the secret and evaluates a flagged past day; a clock-on outside the window asks for an explanation).
- [x] **Attendance exceptions and corrections.** Approvals queue, correct a punch with a reason (the original is kept), approve, reject or request a correction.
  Verified by `tests/integration/attendance-evaluate.test.ts` and `e2e/phase3-attendance.spec.ts` (admin corrects a late clock-on and the day auto-approves; admin approves a late day and it is recorded as a manual approval).

Not covered by an automated test in Phase 3: the 30-second refresh of the live attendance table, the pg_cron job itself (the evaluation endpoint is tested, the schedule is not), and a real next-day rollover (shift-time cases use seeded past shifts and a direct evaluation instead).

## Phase 4 — Workforce operations

- [x] **Daily work updates.** Draft, submit (re-submitting edits the same record), revisions, attachments, admin review.
  Verified by `tests/unit/work-update-links.test.ts`, `supabase/tests/010_work_updates.sql` and `e2e/phase4-operations.spec.ts` (submitted twice leaves one record).
- [x] **Google Drive integration.** OAuth with `drive.file`, folder Picker, queued sync with retry, graceful "not configured".
  Verified by `tests/unit/secret-box.test.ts`, `tests/unit/outbox-backoff.test.ts` and `tests/integration/drive-sync.test.ts` (against a fake Drive client); `e2e/phase4-operations.spec.ts` asserts "Drive not configured" and "Awaiting configuration". **Not tested against real Google**: no credentials exist.
- [x] **Task management.** Assign to a person or department, priorities, status flow, comments, attachments, reminders.
  Verified by `lib/tasks/schema.test.ts`, `supabase/tests/011_tasks.sql` and `e2e/phase4-operations.spec.ts` (assign, in progress, submitted, admin completes).
- [x] **Employee requests.** Typed requests, threads, attachments, password-reset approval issuing a one-time link.
  Verified by `supabase/tests/012_requests.sql`, `tests/integration/requests.test.ts` (approval, and another employee can't see a request or its attachment rows) and `e2e/phase4-operations.spec.ts` (thread round trip, copy-link box).
- [x] **Notifications.** In-app bell with polling, mark read, de-duplicated; email outbox.
  Verified by `supabase/tests/009_notifications.sql`, `tests/unit/outbox-backoff.test.ts` and `e2e/phase4-operations.spec.ts` (unread count, mark all read).

Not covered by an automated test in Phase 4: uploading an attachment through the browser (task, request or work update; the signed-upload actions need a request context, so the integration test checks the row-level access they rely on), the Drive Picker, and real Google or Resend delivery.

## Phase 5 — Contractor management & finance

- [x] Contractor profiles, encrypted bank details with admin approval, Legal entity & billing settings (`supabase/tests/014_phase5_profiles.sql`).
- [x] Effective-dated service fees and `service_statement()`; C§10 values pinned: BDT 25,000/160 h = 156.25/h, 160 h = 25,000.00, 150 h = 23,437.50, 120 h = 18,750.00 (`supabase/tests/015_phase5_fees.sql`).
- [x] Monthly service statement screens (`tests/integration/statement.test.ts`, `e2e/phase5-finance.spec.ts`).
- [x] Agreements on the offer-letter pipeline: 9 placeholder templates, PDF checksum, accept/decline/signed copy (`supabase/tests/016_phase5_agreements.sql`, `e2e/phase5-agreements.spec.ts`).
- [x] Compliance checklist, organisation assessments, IP contribution and access registers (`supabase/tests/017_phase5_registers.sql`).
- [x] Request Payment, frozen Service Invoices, admin review (`supabase/tests/018_phase5_invoices.sql`, `e2e/phase5-finance.spec.ts`).
- [x] Payment recording, Payment Confirmations, contractor acknowledgement (`supabase/tests/019_phase5_payments.sql`).
- [x] Finance reports, CSV exports, retention flags (`supabase/tests/020_phase5_reports.sql`).
- [x] Restricted Drive archiving (`supabase/tests/021_phase5_drive.sql`, `tests/integration/drive-finance-sync.test.ts`, fake Drive client only).

**Owner inputs still needed:** legal entity details (legal name, registered address and country, signatory; ABN/ACN/GST if applicable), reviewed wording for the 8 contractor agreement templates (seeded as placeholders marked "review with your adviser"), Google OAuth credentials and the three restricted Drive folders.

**Not verified live:** Google Drive and email delivery (no credentials). Compliance tracking is not legal advice.

## Phase 6 — Reporting and deployment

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
| Google Drive | Awaiting configuration (built in Phase 4; verified against a fake client only, until `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_PICKER_API_KEY` are set) |
| Resend (email) | Awaiting configuration (built in Phase 2; falls back to a copy-link notice until `RESEND_API_KEY` and `RESEND_FROM` are set) |
| Discord | Awaiting configuration (not started; Phase 5) |

Discord has not been built. Google Drive and Resend are built but unverified against a live account, and no credentials exist for any of them.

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

## Phase 2 test results

Run on 2026-11-30 against the local Supabase, with Playwright on port 3200 beside a dev server.

| Command | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm run typecheck` | clean |
| `npm test` | 25 files, 174 tests passed |
| `npm run test:integration` | 9 files, 74 tests passed |
| pgTAP (`supabase/tests/*.sql`) | 6 files, 166 assertions passed, run with `psql` |
| `npx playwright test` | 66 tests passed (33 on `chromium`, 33 on `mobile` Pixel 7; `workers: 1`) |
| `npm run build` | clean |

Phase 2 end-to-end specs: `e2e/phase2-activation.spec.ts` (5), `e2e/phase2-employees.spec.ts` (4), `e2e/phase2-onboarding-offer.spec.ts` (4), each run on both projects. The two new specs sign in as the admin once per project and clean up every user, document, storage object and offer they create.

## Phase 3 test results

Run on 2026-12-01 against the local Supabase, with Playwright on port 3200 beside a dev server.
## Phase 4 test results

Run on 2026-12-01 against the local Supabase, with Playwright on port 3300 beside a dev server.

| Command | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm run typecheck` | clean |
| `npm test` | 31 files, 216 tests passed |
| `npm run test:integration` | 11 files, 88 tests passed |
| pgTAP (`supabase/tests/*.sql`) | 10 files, 230 assertions passed, run with `psql` |
| `npx playwright test` | 78 passed (39 on `chromium`, 39 on `mobile` Pixel 7; `workers: 1`) |
| `npm run build` | clean |

Phase 3 end-to-end spec: `e2e/phase3-attendance.spec.ts` (6 tests per project, 12 in all, all passing). The Playwright web server sets `CRON_SECRET=e2e-cron-secret` for the evaluation endpoint test.

The Settings tab list now scrolls sideways on narrow screens (`max-w-full justify-start overflow-x-auto`, as on the employee profile). The five tabs were wider than a phone and widened the whole page, which made the Organisation field time out in the mobile e2e.

Phase 2 specs updated for the Phase 3 renames: the "Create employee" button is now "Create person" and the directory search label is "Search people". `supabase/tests/008_attendance.sql` now back-dates only its own test employee's break, so it no longer trips over other breaks in the local database.
| `npm test` | 29 files, 188 tests passed |
| `npm run test:integration` | 12 files, 89 tests passed |
| pgTAP (`supabase/tests/*.sql`) | 11 files, 242 assertions passed, run with `psql` |
| `npx playwright test` | 76 tests passed (38 on `chromium`, 38 on `mobile` Pixel 7; `workers: 1`). It needs the shared admin TOTP to itself, so run it while no other Playwright run uses the same local database |
| `npm run build` | clean |

Phase 4 end-to-end spec: `e2e/phase4-operations.spec.ts` (5 tests per project). It creates one employee, signs in as the admin and the employee once per project, and removes every user, task, request, work update, notification and storage object it creates.

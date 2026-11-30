# KidneyMate HR & Workforce Platform — Design

Date: 2026-11-30 · Status: awaiting approval
Requirements (verbatim, authoritative for *what*): [`docs/requirements.md`](../../requirements.md) — cited below as `R§n`.
This document records *how* it gets built, the decisions already made, and what is left to the builder.

## 1. Intent

Replace KidneyMate's Discord timesheet bot with one cloud HR platform: an Admin Portal and an Employee (Staff) Portal over a shared backend. It covers HR records and onboarding, availability, server-authoritative attendance with configurable auto-approval, daily work updates stored in Google Drive, light tasks, requests and reports. Users are a small startup team (~10 people) in Bangladesh and Melbourne.

What matters most, in order: **attendance cannot be wrong or lost**, permissions are enforced on the server and in the database, the system is simple to run, and it costs **$0/month**.

### Goals
Everything in `R§1–24`, built in the phase order in `R§25`.

### Non-goals
Payroll, recruitment, appraisals, biometrics, GPS or surveillance (`R§25`); Jira-like task management (`R§14`); certified e-signatures (`R§7`); separate microservices or databases.

### Anti-goals (failure even if it "works")
- A browser-side clock, or any client-supplied timestamp, decides recorded time.
- An employee can read or alter another employee's data, or approval/timestamp fields, through a direct API call.
- A Google Drive, Resend or Discord outage blocks clocking on/off or loses a submitted work update.
- Original punches are silently overwritten.
- A UI shows success before the server confirms it.
- A paid service gets switched on, or the free tier is exceeded so the site pauses.

## 2. Constraints

- **Everything free (owner's decision).** No card on file anywhere.
- **Hosting: Netlify Free (owner's decision).** 300 credits/month hard cap; the site **pauses** if exceeded. Production deploy ≈ 15 credits, bandwidth ≈ 20 credits/GB, compute ≈ 10 credits/GB-hour. Deploy previews are free. Commercial use is permitted. Estimated use for ~10 staff is ~150 credits/month with ≤ 8 production deploys.
- **Supabase Free:** 2 projects, 500 MB database, 1 GB storage, 5 GB egress, **no automatic backups**, paused after 7 days with no activity.
- **Resend Free:** 100 emails/day, 3,000/month, 1 verified domain (confirm on signup).
- **Google Drive:** uploads must run as the admin's Google account through OAuth. Service accounts have no storage of their own and cannot write into a personal Drive.
- The repo starts empty. There are no brand assets.
- Local tooling: Node 24, Supabase CLI, Docker, psql.

## 3. Approaches considered

**Hosting (decided: Netlify Free).**
- *Netlify Free*: native Next.js support; predictable risk the team controls (deploy count). Chosen.
- *Cloudflare Workers Free*: generous on requests, but a 10 ms CPU limit per request makes server rendering and PDF generation fail unpredictably. Rejected; that would be fatal for a clock-on button.
- *Google Cloud Run*: no runtime limits, but needs a card on a billing account. Rejected under the "everything free" rule.

**Backend shape (builder's call, stated to owner).**
- *One Next.js app serving both hostnames* plus Supabase (Postgres, Auth, Storage). Chosen: one deploy, one backend, no duplication.
- *Two Next.js apps in a monorepo*: doubles deploys (credits) and configuration for no gain.
- *Separate API service*: unnecessary infrastructure (`R§2`).

**Where business rules live.**
- *Attendance state machine in Postgres functions; rules engine as a pure TypeScript module.* Chosen. The database guarantees integrity (locks, constraints, server time). TypeScript keeps the approval rules readable and unit-testable against the `R§24` acceptance cases.
- *All in TypeScript*: integrity would depend on the app never racing. Rejected.
- *All in SQL*: rules become hard to test and change. Rejected.

## 4. Architecture

```
admin.kidneymate.com.au ─┐                         ┌─ Supabase Postgres (RLS, functions, pg_cron, pg_net)
                         ├─ Netlify: one Next.js ──┼─ Supabase Auth (password, TOTP MFA, Discord OAuth)
staff.kidneymate.com.au ─┘   app (App Router)      ├─ Supabase Storage (private buckets)
                                                    ├─ Google Drive API v3 (work updates only)
                                                    ├─ Resend (transactional email)
                                                    └─ Discord (OAuth login + channel webhooks)
GitHub Actions (nightly) ── encrypted backup → private Drive "Backups" folder (not the work-update folder)
```

### Stack
Next.js (latest stable, App Router, TypeScript strict), Tailwind CSS, shadcn/ui (Radix), `@supabase/ssr`, zod, react-hook-form, `@date-fns/tz` + date-fns, `@react-pdf/renderer` (offer letters), `@googleapis/drive` + `google-auth-library`, `resend`, papaparse (CSV). Tests: Vitest, pgTAP (`supabase test db`), Playwright. Use established libraries for anything security-critical. Add no dependency without a reason.

### Portal routing
- `middleware` reads the `Host` header. `admin.*` rewrites to `app/(admin)/…`, `staff.*` to `app/(staff)/…`. Any other host sends you to staff.
- Locally: `admin.localhost:3000` and `staff.localhost:3000` (browsers resolve `*.localhost`).
- Auth cookies are **host-only**, never shared across subdomains, so an admin session never exists on the staff host and vice versa.
- Each portal's layout also checks the role on the server. Middleware is convenience, not security.
- Netlify: one site, staff domain as primary, admin as a domain alias.

### Code layout (indicative)
```
app/(admin)/…  app/(staff)/…  app/api/{cron,integrations,exports}/…
lib/attendance/   rules engine (pure), evaluation service
lib/time/         tz helpers (work date, window conversion)
lib/integrations/ drive, resend, discord — each with a "not configured" state
lib/auth/         session, role guards, rate limiting
components/ui/    shadcn primitives;  components/…  shared app components
supabase/migrations, supabase/tests (pgTAP), supabase/seed.sql
e2e/ (Playwright)   docs/
```

## 5. Identity, authentication, authorisation

### Accounts
- `app_users` (id = `auth.users.id`, role `admin|employee`, username unique, status `invited|onboarding|active|suspended|archived`, self_password_changes_used, discord_user_id, discord_linked_at).
- `employees` (1:1 with employee-role `app_users`; HR fields).
- Admins are not employees. If the admin also works shifts, they get a separate employee account.
- **First admin:** CLI script `npm run admin:create` using the service-role key. There is no public registration on either portal.

### Employee creation and activation (`R§4`)
1. The admin enters name, email, employee ID, title, department and start date.
2. Server generates the username: `FullNameWithoutSpaces` (letters/digits only, diacritics stripped). Collisions get a numeric suffix: `JohnSmith2`, `JohnSmith3`.
3. Server creates the auth user with `password = username` (the requested convention), status `invited`. Sign-in rejects any status except `onboarding`/`active`.
4. Server creates an activation token: 32 random bytes, only the **SHA-256 hash** stored, expires in 72 h, single use. It emails `staff…/activate?token=…` via Resend.
5. The activation page requires the valid token **and** the username + initial password. It then forces a new password (min 12 chars, checked against the name/username). That spends the one self-service change and sets status `onboarding`.
6. Admin can re-issue a token, which invalidates the previous one. **If Resend is not configured,** the admin sees a copyable one-time link labelled "email not configured — deliver privately". This exists for development and bootstrap.

### Sign-in
- **Staff:** username + password. A server action looks up the email by username (service role) and calls Supabase `signInWithPassword`. Errors are generic. Rate limited.
- **Admin:** email + password, then **TOTP MFA required**. Supabase MFA; enrolment is forced at first admin login. Admin data access requires `aal2`.
- **Persistent sessions:** Supabase refresh tokens in httpOnly, Secure, SameSite=Lax, host-only cookies.
  - Staff sessions last 30 days, rolling.
  - Admin sessions: 12 h inactivity timeout (set in Supabase Auth session settings).
  - Access-token lifetime: 10 min.

### Password changes (`R§4`)
- Employees cannot call `auth.updateUser({password})` usefully. The app never exposes it, and the only allowed self-change happens during activation, in a server action that checks `self_password_changes_used = 0`.
- **Later changes:**
  1. The employee submits a Password reset request (`R§15`).
  2. The admin approves it.
  3. The server issues a reset token (same hashed, expiring, single-use scheme, 1 h) and emails it.
  4. The employee sets the new password through a server action using the admin API.
  5. All the user's sessions are revoked (rows in `auth.sessions` deleted via a security-definer function).
- The admin can trigger the same flow. The admin never sees or sets a password.

### Discord login (`R§4`)
- Supabase Discord provider; **"allow new users to sign up" disabled**, so OAuth cannot create accounts.
- **Linking:** a signed-in employee clicks *Connect Discord*, which calls `linkIdentity`. The callback records `discord_user_id` + `discord_linked_at`.
- **Login:** *Sign in with Discord.* The callback verifies that the Discord identity maps to an `app_users` row with `discord_linked_at` set and status `active|onboarding`. Otherwise it signs out and shows a neutral error. This also defeats Supabase's automatic same-email identity linking.
- Unlink: `unlinkIdentity` and clear the columns. The admin can see and remove links.

### Authorisation (enforced in the database)
- **RLS on every table.** Helpers: `auth_role()`, `is_active_user()`, `is_admin()`. `is_admin()` requires role admin, status active and JWT `aal = aal2`.
- Employees `SELECT` their own rows only.
- Employees **have no direct INSERT/UPDATE** on attendance, approvals, statuses or audit tables. Those change only through `SECURITY DEFINER` functions that check the caller and use `now()`.
- Suspended/archived users fail `is_active_user()`, so they lose data access immediately even with a still-valid access token. Their sessions are revoked as well.
- The service-role key is used only in server code for: account creation, integrations, cron, and exports that run as admin. It is never sent to the client.
- **Rate limiting:** a Postgres-backed fixed-window counter (`rate_limits` table + function), applied to sign-in, activation, reset, punches and uploads.
- **CSRF:** Server Actions rely on Next's origin check. Route handlers that mutate state verify `Origin`. Cron routes require `Authorization: Bearer CRON_SECRET`.

## 6. Data model (core tables)

All tables have `id uuid`, `created_at` and `updated_at` where they apply. All timestamps are `timestamptz` (UTC).

| Area | Tables |
|---|---|
| Org | `org_settings` (singleton: name, company details, signatory, brand colour, logo path, reporting_tz, attendance rule config jsonb validated by zod, integration status), `departments` |
| People | `app_users`, `employees`, `auth_tokens` (activation/reset, hashed) |
| Documents | `employee_documents` (type, title, visible_to_employee), `employee_document_versions` (storage path, sha256, uploaded_by) |
| Offers | `offer_letter_templates`, `offer_letters` (status draft/issued/accepted/declined), `offer_letter_versions` (rendered content, pdf path, sha256, issued_at); acceptance stores version id + timestamp |
| Availability | `availability_requests` (admin asks for a 14-day period), `availability_submissions` (employee, period start/end, entry tz, status, reviewer, reason), `availability_windows` (submission_id, work_date, starts_at, ends_at; or an `unavailable` marker) |
| Attendance | `shifts`, `breaks`, `attendance_events` (append-only punch log with idempotency key), `attendance_days` (employee + work_date unique; current evaluation), `attendance_day_versions` (snapshot per evaluation/approval), `attendance_corrections` (before/after, actor, reason) |
| Work updates | `work_updates` (employee + work_date **unique**), `work_update_revisions`, `work_update_attachments`, `drive_folders` (path → folder id cache), `drive_sync_jobs` |
| Tasks | `tasks` (assignee employee *or* department), `task_comments`, `task_attachments`, `work_update_tasks` (link) |
| Requests | `requests` (type, subject, body, work_date, times, claimed minutes, status), `request_messages`, `request_attachments` |
| Comms | `notifications` (in-app), `outbound_messages` (email/discord outbox with status, attempts, next_attempt_at, dedupe_key unique), `email_templates`, `discord_channels` (purpose → webhook URL, stored encrypted) |
| Ops | `audit_log` (append-only; no UPDATE/DELETE grants for any app role), `rate_limits`, `integration_credentials` (encrypted), `import_batches`, `import_rows` |

### Database-level guarantees
- **One active shift per employee:** partial unique index on `shifts(employee_id) WHERE clock_off_at IS NULL`.
- **No overlapping shifts:** `EXCLUDE USING gist (employee_id WITH =, tstzrange(clock_on_at, coalesce(clock_off_at,'infinity')) WITH &&)` (btree_gist).
- **One open break per shift, and breaks inside their shift:** partial unique index plus a check trigger.
- **One work update per employee per day:** `UNIQUE (employee_id, work_date)`.
- **Idempotent punches:** `attendance_events(employee_id, idempotency_key) UNIQUE`. A retry with the same key returns the original result.
- **Originals never overwritten:** `shifts` and `breaks` keep `original_*` columns, set by the punch and immutable (trigger). Effective values change only through the correction function, which writes `attendance_corrections`.
- **Sensitive files:** secrets for integrations are encrypted with a server key (`APP_ENCRYPTION_KEY`, AES-256-GCM) before storage.

### Storage buckets (all private)
- `hr-documents/{employee_id}/…` — employee read only where `visible_to_employee`.
- `avatars/…`
- `work-update-staging/{employee_id}/…` — deleted after a successful Drive sync.
- `request-attachments/…`

Access is by short-lived signed URLs issued by the server after a permission check.

## 7. Time zones (`R§16`)

- Supported display zones: `Asia/Dhaka`, `Australia/Melbourne`. The org reporting zone defaults to `Asia/Dhaka`. Each user has `display_tz`.
- **Work date** = the date in the org reporting zone at the instant a shift starts. This handles overnight shifts. Availability windows use the same rule: their work date is the org-zone date of their start. That way availability and attendance always line up.
- Availability is *entered* in the employee's chosen zone. The submission stores that zone. Each window is converted to UTC instants at save time with `@date-fns/tz`, so Melbourne DST is handled by the IANA rules. Admin views show the entry zone next to each schedule.
- Changing a display zone affects rendering only.
- Tests cover: overnight shifts, and the Melbourne DST transitions on 2026-04-05 and 2026-10-04 (wall-clock 09:00–17:00 across a change still yields 8 h).

## 8. Availability (`R§8`)

- Availability is **date-specific**: a submission covers a date range, either one week (Mon–Sun) or an admin-requested 14-day period. There is no recurring template. "Copy previous week" copies the windows forward by 7 days.
- **Statuses:** not submitted / pending approval / approved / rejected / changes requested.
- **Effective availability for a date** = the windows of the **latest approved** submission covering that date. A pending submission never replaces it (`R§24`). Omitted dates count as unavailable.
- Approving a submission that changes dates which already have attendance triggers re-evaluation of those days.
- **Review UI:** a side-by-side current-vs-proposed grid per date. Approve, reject, or request changes; rejecting and requesting changes need a reason.

## 9. Attendance (`R§9–12`)

### State machine (Postgres)
`attendance_punch(action, idempotency_key, explanation)`. Actions: `clock_on`, `start_break`, `end_break`, `clock_off`, and `clock_off` with `end_open_break = true`. Each call:
1. Locks the employee row and checks the transition against the current state (`clocked_off → working → on_break …`).
2. Uses a single `now()` for everything. Clock-off during a break closes the break and the shift with the same timestamp.
3. Writes the event, updates `shifts`/`breaks`, and sets `attendance_days.needs_evaluation = true`.
4. Returns the authoritative state: shift/break start times, today's totals so far, and exception flags.

Clock-on/off tolerance checks run inside the same call, against effective availability. They return `explanation_required` so the UI can show the explanation modal **after** the punch is already saved. The explanation is attached afterwards through `attendance_explain(shift_id, kind, text)`. A missing explanation leaves the exception flagged "explanation outstanding".

The client generates the idempotency key once per button press. The button is disabled until the server responds, and the request is retried with the same key on network failure. Live counters are computed in the browser from server timestamps and refetched on focus/reconnect, so closing the browser, signing out or switching device changes nothing.

### Rules engine (`lib/attendance/rules.ts`, pure)
`evaluateDay(input) → { status, ruleResults[], scheduledMin, netMin, breakMin, exceptions[] }`. Input is the day's shifts, breaks, effective windows and the config. Thresholds come from `org_settings`; defaults follow `R§11`.

- **Scheduled duration:** the union of approved windows (overlaps merged).
- **Net:** Σ(clock_off − clock_on − recorded breaks) across shifts. Gaps between shifts don't count.
- **Shift-to-window association:** each shift is associated with the windows its working intervals overlap.
  - Rule 1 compares clock-on with the start of the first associated window.
  - Rule 2 compares clock-off with the end of the last associated window.
  - A shift associated with no window fails Rule 5.
  - Boundaries are inclusive, compared at minute precision. Seconds are truncated before comparison, so 09:30:59 counts as 09:30.
- **Rule 5:** every *working* interval (a shift minus its breaks) must lie inside some window widened by the tolerances, or inside the union of adjacent windows. A break may span a gap; working time inside a gap fails.
- **Rule 4:** optional, inclusive 5–10 h by default. Independently enable/disable/edit.
- **Rule 6 validity:** an open shift or break, an overlap, an impossible sequence, missing availability, or a duplicate makes the day **Incomplete** (or pending review for missing availability). It can't be approved until corrected.
- **In progress** while a shift or break is open and the missing-clock-off threshold hasn't passed. After the threshold the day becomes **Incomplete**.
- **Auto-approve** if every enabled rule passes and no exception is unresolved. Otherwise the day goes to **Pending review**. Versions record `approval_mode = auto|manual`.

### Evaluation service
- Runs after every clock-off, correction, availability approval and import batch. It also runs on a 10-minute cron sweep of `needs_evaluation` days, so a crash between a punch and an evaluation self-heals.
- Each evaluation writes an `attendance_days` update and an `attendance_day_versions` snapshot.
- **Official totals** = the latest **approved** version. If a later change re-opens an approved day, reports keep the prior approved hours as official and show the new figures as "unresolved revision".
- An approved day guarantees a `work_updates` row exists, status `pending` if empty.

### Corrections and approvals (`R§12`)
- **Admin correction:** `attendance_correct(...)` with a mandatory reason. It records before/after, actor and time, then re-evaluates. Originals stay visible.
- **Employee correction requests:** an Attendance correction request with the claimed times. Nothing changes until the admin applies it.
- The Approvals page has three tabs: attendance exceptions, availability, correction requests. Each exception row shows the fields in `R§12`. Red appears only for unresolved genuine exceptions.
- **Missing clock-off:** a pg_cron job flags shifts open longer than the configured threshold. Default: 2 h past the scheduled finish, or 14 h with no schedule. It notifies the admin and the employee and never fabricates a clock-off.

## 10. Work updates & Google Drive (`R§13`)

- **Clock-off prompt:** after a confirmed clock-off, the UI opens the work-update form. Dismissing it leaves an outstanding item on the dashboard.
- **Saving:** a submit writes the PostgreSQL record + revision first. That is authoritative. Attachments go to `work-update-staging` with resumable upload and visible progress. The same work date reuses the same record; employees append.
- **Emptying an update** returns it to `pending`. Every save creates a revision.
- **Drive connection:**
  - The admin connects in Settings with Google OAuth, scope **`drive.file`** (non-sensitive, so the app can be "In production" without Google verification and refresh tokens don't expire after 7 days). The admin picks the destination folder with **Google Picker**, which grants the app access to it. Default: folder `1Ym550DVU_PL4gpmGMi9S0035C4MjOaWM`.
  - The refresh token is stored encrypted.
  - "Test connection" creates and deletes a probe file.
  - The connection also checks that the folder is not shared "anyone with link". If it is, the admin sees a warning before uploads are enabled.
- **Sync job (`drive_sync_jobs`):** enqueued per submission and processed immediately when possible, otherwise by the 10-minute cron.
  - Retries use exponential back-off, max 10 attempts, then "failed — retry" in Settings and on the update.
  - Folder path: `Work Updates/YYYY/MonthName/Department/Full Name - EMPID/YYYY-MM-DD/`. Find-or-create goes through the `drive_folders` cache keyed by full path, so folders are never duplicated.
  - The summary is a Markdown file `work-update.md` (name, department, date, hours labelled pending/approved, completed work, tasks, links). It is **updated in place** on edits, using the stored file id.
  - Attachments go in `Attachments/`, each uploaded once (keyed by attachment id). Staging copies are deleted after a confirmed upload.
- **Isolation:** files are never made public. Employees see their own files through the app; the server proxies downloads after a permission check. The admin gets an "Open in Drive" link.
- **What never goes to Drive:** no HR documents and no attendance explanations, because the summary excludes them.
- **Review statuses:** pending / submitted / changes requested / reviewed. Sync status is shown separately.

## 11. HR, offers, tasks, requests, notifications

- **Directory and profiles:** follow `R§6`.
  - **Employment type:** full-time / part-time / casual / contractor / intern.
  - **Compensation:** amount + ISO currency + period (hourly/monthly/annual).
  - Departments are seeded with the five in `R§6`.
- **Onboarding:** a stepper (personal details → documents → initial availability → review & submit). Drafts autosave. On submit the admin is notified and can "request corrections", which sends the onboarding back with a note.
- **Offer letters:**
  - The template is Markdown with `{{merge_fields}}`. The admin edits the merged Markdown per offer, previews it as HTML, and generates the PDF with `@react-pdf/renderer` using branding from settings.
  - Issuing does three things: it stores an immutable version + PDF in `hr-documents`, emails the PDF via Resend, and sets status `issued`.
  - The employee views the offer and selects Accept/Decline, which records the version id + timestamp. The wording says "acknowledgement", not a signature.
- **Tasks:** list + status views. If a task is assigned to a department, each member sees it; one shared record. Comments and attachments use Supabase storage (not Drive). Admin actions: review → request changes / complete.
- **Requests:** threaded messages. Statuses Open / Awaiting response / Resolved / Rejected. Password-reset requests have the extra Approve action (§5).
- **Notifications:** an in-app bell (polling every 60 s; no realtime needed).
  - Email and Discord go through `outbound_messages`, with `dedupe_key` to prevent repeats, processed by cron with retries.
  - Discord messages go to configured **channel webhooks**. They are minimal: an event type, the person's Discord mention if linked, and a link back to the app. They never contain confidential content.
  - Any integration being down just leaves messages queued.

## 12. Dashboards, reports, import (`R§17–18`)

- **Admin overview:** metric counts, a live attendance table (30 s refresh), and an action-required list. No charts.
- **Reports:** daily, weekly (Mon–Sun) and monthly (weeks clipped to the month), built from SQL views over `attendance_days` + the latest approved version.
  - Approved, pending, rejected and incomplete hours are shown in separate columns.
  - CSV exports use the same queries, so totals match.
  - CSV cells are escaped against formula injection (`= + - @`).
- **Historical import:**
  1. Upload the CSV.
  2. Map columns (auto-detected where possible).
  3. Match employees by employee ID, username or email.
  4. Preview with validation and duplicate detection (same employee + overlapping clock-on, or the same source reference).
  5. Commit as `source = import` with a source ref.
  - Imported days keep any supported approval status. Imports generate no notifications or work-update requests.

## 13. Background jobs

pg_cron in Supabase:
- Pure-SQL jobs: missing clock-off detection, task-deadline notifications, outstanding work-update reminders, rate-limit cleanup.
- Every 10 min, a `pg_net` POST to the Netlify route `/api/cron/tick` (bearer secret). The route drains `drive_sync_jobs` and `outbound_messages` and runs pending evaluations.

Cost check: ~4,300 calls/month × ~0.3 s ≈ well under 10 credits.

## 14. Deployment, operations, backups (`R§23`)

- **Branches:** `main` = development. Deploy previews are free. Netlify production builds come only from the `production` branch, so releases are deliberate (target ≤ 8/month). Credit-usage notifications are enabled.
- **Environments:** local (Docker Supabase via `supabase start`, seed data) and production (one Supabase Free project). A staging Supabase project is optional (the second free slot).
- **Domains:** `staff.kidneymate.com.au` primary and `admin.kidneymate.com.au` alias on one Netlify site. HTTPS via Let's Encrypt. Supabase Auth redirect URLs list both.
- **Backups:** a nightly GitHub Actions workflow (private repo; free minutes suffice):
  1. `pg_dump` of the production database plus a copy of every Storage bucket.
  2. Archive and encrypt with **age**, using a public key. The private key is kept offline by the admin.
  3. Upload with rclone (admin OAuth) to a **separate private Drive folder** `KidneyMate Backups`. Keep 30 daily + 12 monthly copies.

  The same run keeps the Supabase project active. A documented restore procedure is tested once before go-live.
- **Documentation:** `.env.example` (names only) and docs covering every item in `R§25 Required documentation`, including the free-tier limits table and the expected cost of **$0/month**.

## 15. Design system

- Neutral greys and one configurable brand accent (stored in settings, exposed as a CSS variable). Default accent: a restrained teal-blue. No logo is invented; the org name renders as text until a logo is uploaded.
- Inter or Geist typography, 14 px base for tables, compact rows, subtle borders, small radii (6 px).
- Light and dark modes via tokens, following the system setting.
- **Admin:** collapsible sidebar with the ten sections in `R§21`. The header holds notifications, the time-zone selector and the profile menu.
- **Staff:** bottom tab bar on mobile (Home, Attendance, Availability, Tasks, More), sidebar on desktop. On mobile, the attendance button is the largest element on Home, within thumb reach.
- Every page needs loading, empty, error and saving states. Destructive or irreversible actions use confirm dialogs. Success toasts appear only after the server confirms.

## 16. Testing & acceptance

- **Vitest:** the rules engine against every `R§24` attendance case. Also time-zone/work-date/DST, username generation, the CSV escaper, and report aggregation.
- **pgTAP:**
  - RLS for each table (employee A cannot read B; employees cannot write protected columns; suspended users see nothing).
  - Punch-function transitions, idempotency, the overlap and one-active-shift constraints, and immutability of originals and audit rows.
- **Playwright (local Supabase):** activation → onboarding, clock on/break/off with a duplicate tap, a second device restoring a shift, availability submit/approve, offer issue/accept, work update with a mocked Drive.
- **Integrations:** tested against mocks. Real Drive/Resend/Discord checks are recorded as *awaiting configuration* until credentials exist. Nothing is reported verified that wasn't run.
- A results table maps each `R§24` criterion to the test that covers it, in `docs/acceptance.md`.

## 17. Delivery

Phases follow `R§25`. Each phase gets its own implementation plan (`docs/superpowers/plans/…`) and ends with passing tests and a short checklist update in `docs/checklist.md`. **Phase 1** = repo setup, schema foundation, auth (staff + admin MFA), RLS helpers, design system, both portal shells with working navigation.

## 18. Builder's calls (made here, owner may override)

| Decision | Choice |
|---|---|
| Admin account | Separate from employee accounts; created by CLI |
| Activation | Token + username/initial password, then forced password change |
| Fallback | Admin can copy the activation link when email isn't configured |
| Token expiry | Activation 72 h; reset 1 h |
| Session length | Staff 30 days rolling; admin 12 h + MFA |
| Availability | Date-specific submissions (weekly or requested 14-day), no recurring template |
| Work date | Org reporting zone, by shift start; availability uses the same rule |
| Rules 1 & 2 with split windows | Compared to the first/last window the shift covers |
| Missing clock-off threshold | Default 2 h past scheduled finish, or 14 h with no schedule |
| Drive access | Scope `drive.file`; folder picked with Google Picker |
| Work summary format | Markdown |
| Discord | Channel webhooks only (no bot) |
| Notifications | Polling, not realtime |
| Offer templates | Markdown with merge fields → react-pdf |
| Employment types and compensation | Fields as in §11 |
| Backups | age-encrypted, to a separate private Drive folder via GitHub Actions |
| Releases | Netlify production deploys only from the `production` branch |

## 19. Inputs still needed from the owner (non-blocking for Phase 1)

- KidneyMate logo and brand colour(s), if any exist.
- A sample CSV export from the Discord timesheet bot (Phase 5).
- At deployment: DNS access for `kidneymate.com.au`, plus accounts for Netlify, Supabase, Resend, a Google Cloud project and a Discord application. Setup steps will be documented.

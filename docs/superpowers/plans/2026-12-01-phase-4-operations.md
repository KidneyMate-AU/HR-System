# Phase 4 — Work Updates, Google Drive, Tasks, Requests & Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Daily work updates, one per person per work date, stored in Postgres and mirrored to Google Drive with retries; lightweight tasks; employee requests with threaded replies (including password-reset requests); and one in-app notification system with an email outbox.

**Architecture:**
- Postgres is the source of truth for everything.
- Google Drive is a mirror. It is written by a server-side job queue (`drive_sync_jobs`) using the admin's OAuth refresh token (scope `drive.file`, folder picked with Google Picker).
- Notifications are one table, read by a polled bell. Email goes through an outbox, drained by the cron route.

**Tech Stack:**
- Existing stack.
- New: `@googleapis/drive` + `google-auth-library`.

**Spec:**
- Design: `docs/superpowers/specs/2026-11-30-kidneymate-hr-platform-design.md` §10–11, §13; `docs/superpowers/specs/2026-12-01-phases-3-5-design.md`.
- Requirements: `docs/requirements.md` R§13–15, R§19.

## Global Constraints
- Phase 1–2 constraints are unchanged: RLS and explicit grants, audit triggers, the local ports, migrations via `supabase migration up --local`, pgTAP via psql, the commit trailer, and e2e on port 3200 with origin env overrides, because the user's dev server holds 3000.
- **One work update per person per work date** (`unique (employee_id, work_date)`). Every save writes a revision. Emptying an update returns its status to `pending`.
- **Statuses (exact):**
  - work updates: `pending`, `submitted`, `changes_requested`, `reviewed`;
  - Drive sync: `not_configured`, `queued`, `synced`, `failed`;
  - tasks: `upcoming`, `todo`, `in_progress`, `blocked`, `submitted`, `completed`;
  - task priority: `low`, `normal`, `high`;
  - requests: `open`, `awaiting_response`, `resolved`, `rejected`;
  - request types: `attendance_correction`, `availability_change`, `password_reset`, `document_request`, `general`.
- **Drive must never hold** HR documents, attendance explanations or financial records. The work-summary Markdown holds only: name, department, work date, hours (labelled pending/approved), summary, tasks and links.
- **Drive outages** never block saving an update, attendance or anything else. Failures retry with exponential back-off, up to 10 attempts, then `failed` with a manual retry.
- **Default Drive folder:** `1Ym550DVU_PL4gpmGMi9S0035C4MjOaWM`. Folder path: `Work Updates/YYYY/MonthName/Department/Full Name - CODE/YYYY-MM-DD/`. Folder ids are cached by full path, so folders are never duplicated.
- **Attachments:**
  - Allowed: PDF, PNG, JPEG, DOCX, plus `text/plain` and `text/csv`.
  - At most 10 MB each.
  - Staged in a new private bucket `work-update-staging` and deleted after a confirmed Drive upload.
  - Upload uses Phase 2's signed-upload pattern (`lib/documents/*` prepare/finalize with an HMAC `pendingId`). Reuse it; don't duplicate it.
- **Notifications:** insert through one SQL function `notify(p_user uuid, p_kind text, p_title text, p_link text, p_dedupe text)`. Dedupe is enforced by `unique (user_id, dedupe_key)`. Nothing financial or confidential goes in titles.
- **Password-reset requests:** an employee request of type `password_reset` is approved by an admin. Approval calls Phase 2's `sendPasswordResetLink`. Reuse it.

## Review Focus
1. **Submitting the same work update twice** (double click, retry) must leave one record, one new revision and no duplicate Drive file. Tests: pgTAP in Task 2, integration in Task 3.
2. **Google not configured, or revoked mid-run**, must still save the update. Sync status shows `not_configured`/`failed` and recovers on retry. Test: integration in Task 3, using a mocked Drive client.
3. **An employee reading another employee's request thread, task attachments or work update by id** must be denied. Tests: pgTAP in Tasks 2, 4 and 5.
4. **A notification storm** (the cron reminder runs every 10 minutes) must not create duplicate notifications for the same event. The dedupe key prevents it. Test: pgTAP in Task 1.
5. **A department-assigned task** must be visible to every current member of that department, and stop being visible to someone who moves department. Test: pgTAP in Task 4.

---

### Task 1: Notifications and email outbox
**Files:**
- Migration `20261203000100_phase4_notifications.sql`.
- `lib/notifications/{queries.ts,actions.ts}`, `components/shell/notification-bell.tsx`, used in both shells' headers.
- `lib/outbox/drain.ts`.
- `app/api/cron/tick/route.ts`: bearer `CRON_SECRET`. It drains the outbox, and Phase 4 Task 3 adds Drive jobs. If Phase 3's `/api/cron/attendance` exists by merge time, `tick` calls the same evaluation function.
- `supabase/tests/009_notifications.sql`.

**Produces:**
- `notifications (id, user_id, kind text, title text check (length(title) <= 160), link text, dedupe_key text, read_at, created_at, unique (user_id, dedupe_key))`.
  - RLS: users select and update their own rows, and may only set `read_at`. Inserts go only through `notify()` (security definer, granted to `service_role` and `authenticated`, which may notify only admins or itself) or through server code using the service role.
- `outbound_messages (id, channel text check in ('email'), to_user uuid, template_key text, payload jsonb, dedupe_key text unique, status text check in ('queued','sent','failed'), attempts int default 0, next_attempt_at, last_error_code text, created_at)`. Service role only.
- `notifyUser(userId, {kind, title, link, dedupeKey, email?: {templateKey, values}})` (server-only): inserts the notification, plus an outbox row when `email` is set.
- `drainOutbox(limit=20)`: renders through `renderEmail` and sends through `sendEmail`. Back-off is `min(2^attempts minutes, 6h)`; after 10 attempts the row becomes `failed`. It never logs the payload.
- **Bell:** unread count, a popover list of the 20 latest, mark-read on click, "Mark all read". It polls every 60 s, and pauses polling while the tab is hidden.

- [ ] pgTAP: the same dedupe key twice → one row. A user can't read another user's notifications. A user can't change `title`.
- [ ] Unit test of the back-off schedule.
- [ ] Implement, build, commit `feat: in-app notifications, bell and email outbox`.

### Task 2: Work updates schema
**Files:** migration `20261203000200_phase4_work_updates.sql`, `supabase/tests/010_work_updates.sql`.

**Produces:**
- `work_updates (id, employee_id, work_date, status work_update_status default 'pending', summary text check (length(summary) <= 10000), links jsonb default '[]', submitted_at, reviewed_by, reviewed_at, review_note text, drive_status drive_status default 'not_configured', drive_folder_id text, drive_summary_file_id text, created_at, updated_at, unique (employee_id, work_date))`.
- `work_update_revisions (id, work_update_id, summary, links, task_ids uuid[], created_by, created_at)`.
- `work_update_attachments (id, work_update_id, storage_path text unique, file_name, mime_type, size_bytes, drive_file_id text, created_by, created_at)`.
- `work_update_tasks (work_update_id, task_id, primary key both)`. The FK to `tasks` is added in Task 4's migration.
- `drive_folders (path text primary key, folder_id text not null)` and `drive_sync_jobs (id, work_update_id unique, status text, attempts, next_attempt_at, last_error_code)`. Both service role only.
- Bucket `work-update-staging`: private, 10 MB, with the MIME list from the Global Constraints.
- **RPC `save_work_update(p_work_date date, p_summary text, p_links jsonb, p_task_ids uuid[], p_submit boolean) returns uuid`.** The owner only, and only for work dates on which they have a shift or which are today or yesterday in the org zone.
  - It upserts on `(employee_id, work_date)` and inserts a revision.
  - An empty summary with no attachments sets status `pending`. A non-empty summary with `p_submit` sets `submitted`.
  - It enqueues or bumps the `drive_sync_jobs` row.
  - It refuses changes while the status is `reviewed`, unless the admin set `changes_requested`.
- **RLS:** the owner and admins select. Admins update status and review fields through `review_work_update(id, decision, note)`.

- [ ] pgTAP:
  - Double save → one row, two revisions, one job.
  - Emptying the update → `pending`.
  - B can't select A's update.
  - Saving for a date 5 days ago with no shift → refused.
- [ ] RED, then GREEN, then `db:types`, then commit `feat(db): work updates, revisions, attachments and sync jobs`.

### Task 3: Google Drive integration and work-update UI
**Files:**
- `lib/drive/{client.ts,connect.ts,folders.ts,sync.ts}`.
- `app/api/integrations/google/{start/route.ts,callback/route.ts}`.
- `components/settings/google-drive-card.tsx`, added to Settings → Integrations, replacing the static Drive row.
- `app/staff/(app)/work-updates/page.tsx`, `components/work-updates/{work-update-form.tsx,attachment-uploader.tsx,history.tsx}`.
- `app/admin/(app)/work-updates/page.tsx`, `components/work-updates/{admin-list.tsx,admin-detail.tsx}`.
- `tests/integration/drive-sync.test.ts` (Drive client injected and mocked).
- Nav: **Work Updates** for both portals.
- `.env.example`: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_PICKER_API_KEY` (Phase 4).

**Behaviour:**
- **Connect flow:**
  1. The admin clicks Connect. OAuth runs with `access_type=offline`, `prompt=consent`, scope `drive.file`, and a `state` cookie (HMAC).
  2. The callback stores the refresh token encrypted: AES-256-GCM, with a key derived by HKDF from `APP_ENCRYPTION_KEY`, info `google-oauth`. It goes in `integration_credentials (provider pk, ciphertext, updated_by, updated_at)`, service role only.
  3. The Picker selects the folder. The default is the configured folder id.
  4. "Test connection" creates and deletes a probe file. The card warns if the folder is shared publicly with "anyone with link".
  - If the Google env vars are unset, the card shows "Awaiting configuration" and the sync status stays `not_configured`.
- **`syncWorkUpdate(id, deps)`:**
  1. Resolves the folder path through the `drive_folders` cache (find-or-create).
  2. Writes `work-update.md`, creating it or updating it in place by its stored file id.
  3. Uploads new attachments once each, keyed by attachment id, then deletes the staging object.
  4. Sets `drive_status='synced'`.
  - On error, it records `attempts`/`next_attempt_at`. It never throws into the caller.
- **The `/api/cron/tick` route** drains up to 10 due jobs.
- **Staff form:** summary, links, linked tasks (once Task 4 lands; until then the field is hidden), attachments with a progress bar, and a sync status badge. Save draft / Submit.
- **Clock-off prompt:** after a confirmed clock-off (Phase 3), the punch panel navigates to `/work-updates?date=<work date>`. If Phase 3 isn't merged yet, put this one-line hook in the Phase 3 punch panel at merge time; record it as a merge note.
- **Dashboard:** outstanding updates (approved or completed shifts without a submitted update) are listed on Home.
- **Admin:**
  - Filters: person, department and date range.
  - Detail: summary, attachments (preview/download through the existing `/api/documents`-style signed route, adapted to this bucket), revisions, sync status with Retry, "Open in Drive" and the linked attendance day (Phase 3).
  - Actions: Mark reviewed, Request changes (with a note, which notifies the person).

- [ ] Integration tests with mocked Drive:
  - First sync creates the folder path once and the file once.
  - A second sync updates the same file id.
  - A Drive error → `failed`, attempts incremented, update still saved.
  - Not configured → `not_configured` and no throw.
  - Folder-path builder unit test: `Work Updates/2026/December/Development/John Smith - EMP001/2026-12-01`.
- [ ] Implement, build, commit `feat(work-updates): daily updates with Google Drive sync, retries and admin review`.

### Task 4: Tasks
**Files:**
- Migration `20261203000300_phase4_tasks.sql`.
- `lib/tasks/{actions.ts,queries.ts,schema.ts}`.
- `app/admin/(app)/tasks/page.tsx`, `app/staff/(app)/tasks/page.tsx`, `components/tasks/*`.
- `supabase/tests/011_tasks.sql`.
- Nav: **Tasks** for both portals.

**Produces:**
- `tasks (id, title 1–160, description ≤ 10000, assignee_employee_id null, assignee_department_id null, check exactly one assignee, priority, start_date, due_date check (due_date >= start_date), status task_status default 'todo', created_by, created_at, updated_at)`.
- `task_comments (id, task_id, author_id, body 1–4000, created_at)`.
- `task_attachments`: reuse the work-update-staging prepare/finalize pattern with a new private bucket `task-attachments` (10 MB, same MIME list).
- The FK `work_update_tasks.task_id → tasks`.
- **RLS:**
  - Employees see tasks assigned to them, or to their **current** department.
  - Employees update only `status` among (`in_progress`, `blocked`, `submitted`) through `set_task_status`.
  - Admins see and edit everything, and may set `completed` or send a task back to `in_progress` with a comment.
- **Notifications:** assignment notifies the assignee (or every department member); `submitted` notifies admins. A pg_cron daily job notifies about tasks due tomorrow and overdue tasks, using dedupe keys `task:<id>:due` and `task:<id>:overdue:<date>`.
- **UI:**
  - Admin: a list with filters (status, assignee, department, overdue), a create/edit dialog and a review action.
  - Staff: "My tasks" grouped as Overdue / Due soon / Upcoming / Done, with a detail view showing comments and attachments.
  - The work-update form's task picker is enabled.

- [ ] pgTAP:
  - A department task is visible to a current member, and invisible after they move department.
  - An employee can't set `completed`.
  - B can't read A's task.
- [ ] Implement, build, commit `feat(tasks): lightweight tasks with department assignment, comments and reminders`.

### Task 5: Requests
**Files:**
- Migration `20261203000400_phase4_requests.sql`.
- `lib/requests/*`.
- `app/staff/(app)/requests/page.tsx`, `app/admin/(app)/requests/page.tsx`, `components/requests/*`.
- `supabase/tests/012_requests.sql`.
- Nav: **Requests** for both portals.

**Produces:**
- `requests (id, employee_id, type request_type, subject 1–160, body 1–10000, work_date null, requested_start null, requested_end null, claimed_minutes null, status default 'open', created_at, updated_at)`.
- `request_messages (id, request_id, author_id, body 1–10000, created_at)`.
- `request_attachments`: the same pattern, bucket `request-attachments`.
- **RLS:** the owner and admins only.
- **Status flow:**
  - An employee posting → `open`. An admin reply → `awaiting_response`. An employee reply → `open`.
  - An admin sets `resolved`/`rejected`, with a final message.
- **Typed actions:**
  - `password_reset`: the admin's "Approve and send reset link" calls `sendPasswordResetLink`, then resolves the request.
  - `attendance_correction`: shows the claimed times next to the recorded shift. If Phase 3 is merged, an "Apply correction" button opens the Phase 3 correction dialog prefilled; otherwise it is hidden. Record this as a merge note.
  - `availability_change`: links to the Availability page.
- **Notifications:** a new request or employee reply notifies admins; an admin reply or resolution notifies the employee.

- [ ] pgTAP: B can't read A's thread. An employee can't set `resolved`.
- [ ] Integration test: approving a password-reset request issues a reset token and resolves the request.
- [ ] Implement, build, commit `feat(requests): employee requests with threads and password-reset approval`.

### Task 6: E2E, docs, checklist
Cover with e2e:
- Notification bell: count and mark read.
- A work update submitted twice → one record, with sync status "Awaiting configuration".
- Task assign → staff sets `in_progress` → `submitted` → admin completes.
- Request thread round trip, plus a password-reset request approval that shows the copy-link box.

Update the README: the Google Cloud project, OAuth consent screen "In production", `drive.file` scope, Picker API key, the redirect URI, cron (`CRON_SECRET`, plus pg_cron or Netlify scheduled invocation of `/api/cron/tick`), and the new buckets. Update the checklist with counts.

- [ ] All suites green.
- [ ] Commit `test: Phase 4 end-to-end coverage, README and checklist`.

## Execution order
- Task 1, then Task 2, then (Task 3 and Task 4 in parallel), then Task 5, then Task 6.
- **Merge notes for when Phase 3 lands:**
  - the clock-off → work-update navigation;
  - the "Apply correction" request button;
  - `/api/cron/tick` calling the attendance evaluation;
  - the work-update detail linking to the attendance day.

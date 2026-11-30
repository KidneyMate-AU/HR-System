# Phase 3 — Availability & Attendance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Employees and contractors submit availability, which admins approve. Attendance is recorded by a server-side state machine (clock on, breaks, clock off), and every workday is checked by a configurable rules engine. Clean days auto-approve; the rest go to an admin approvals queue with corrections and an audit trail.

**Architecture:**
- **Postgres owns integrity:** constraints, `SECURITY DEFINER` RPCs that use `now()`, exclusion constraints, idempotency keys.
- **A pure TypeScript rules engine** evaluates days. An evaluation service writes versioned day results.
- **A pg_cron sweep** flags missing clock-offs and re-evaluates any days a crash left un-evaluated.
- **Wording:** engagement-type wording comes from `lib/terms.ts`.

**Tech Stack:**
- Existing: Next.js 16.4, Supabase, zod, `@date-fns/tz`, Vitest, pgTAP, Playwright.
- Postgres extensions: `btree_gist`, `pg_cron`.

**Spec:**
- Design: `docs/superpowers/specs/2026-11-30-kidneymate-hr-platform-design.md` §7–9, and `docs/superpowers/specs/2026-12-01-phases-3-5-design.md` ("Cross-cutting", "Phase 3").
- Requirements: `docs/requirements.md` R§8–12, R§16, R§24 (attendance acceptance list).

## Global Constraints
- **Inherited:** all Phase 1 and Phase 2 Global Constraints still apply. That includes RLS on every new table with explicit grants (default privileges are revoked), audit triggers, local ports 55321 and 55322, migrations via `supabase migration up --local`, pgTAP via psql, never `db reset`, and the commit trailer.
- **Timestamps:**
  - All timestamps are `timestamptz` in UTC.
  - **Work date** is the date in `org_settings.reporting_tz` at the shift's (or availability window's) start instant.
  - Display zone affects rendering only.
- **Default rules** (stored in `org_settings.attendance_rules` jsonb, edited in Settings → Attendance, validated by zod):

  | Key | Default |
  |---|---|
  | `clockOnToleranceMin` | 30 |
  | `clockOffToleranceMin` | 30 |
  | `durationToleranceMin` | 60 |
  | `absoluteRange.enabled` | false |
  | `absoluteRange.minHours` | 5 |
  | `absoluteRange.maxHours` | 10 |
  | `missingClockOffAfterFinishMin` | 120 |
  | `missingClockOffNoScheduleHours` | 14 |

  All tolerance comparisons are inclusive, at minute precision, with seconds truncated.
- **Statuses:**
  - Attendance day statuses (exact): `in_progress`, `pending_review`, `approved`, `rejected`, `incomplete`, `correction_requested`.
  - Availability statuses (exact): `not_submitted`, `pending`, `approved`, `rejected`, `changes_requested`.
- **No silent overwrites:**
  - Original punch values (`original_*`) are never overwritten.
  - Corrections write `attendance_corrections` before/after records, with actor and reason.
  - Official reporting uses the latest **approved** day version.
- **Contractual targets:** approved availability never changes them (C§4; Phase 5 owns targets).
- **Wording:** UI copy uses `terms(engagementType)` for person-type words. The buttons Clock On, Start Break, End Break and Clock Off keep exactly those labels.
- **Red:** red status colour only for genuine unresolved exceptions.

## Review Focus
1. **Double tap and network retry on Clock On** must produce exactly one shift. The idempotency key and the partial unique index guarantee it. (pgTAP in Task 5, e2e in Task 10.)
2. **Melbourne DST** (2026-04-05 and 2026-10-04): a 09:00–17:00 Melbourne window across the change must still count as 8 scheduled hours, and the shift's work date must be correct. (Unit tests in Task 3 and Task 6.)
3. **Overnight shift** 22:00–06:00 org-zone belongs to the start date. A second shift the same day must not overlap it. (pgTAP in Task 5, unit test in Task 6.)
4. **Correction of an approved day** must keep the earlier approved version as official until the new evaluation is approved. (Integration test in Task 7.)
5. **A suspended person with an open shift** must not be able to punch, and the open shift must surface as a missing clock-off rather than vanish. (pgTAP in Task 5.)

---

### Task 1: Engagement type, wording, People nav, attendance rules settings
**Files:**
- Migration `supabase/migrations/20261202000100_phase3_engagement.sql`.
- `lib/terms.ts`, `lib/attendance/rules-config.ts`.
- Modify `components/shell/nav-config.ts` (Employees → **People**, same href `/employees`) and the directory filter.
- Settings tab `Attendance` (`components/settings/attendance-rules-form.tsx`).
- Tests `tests/unit/terms.test.ts`, `tests/unit/rules-config.test.ts`.

**Produces:**
- `employees.engagement_type engagement_type not null default 'employee'`, where `engagement_type` is the enum `('employee','contractor')`. Existing rows are untouched.
- `terms(t: 'employee'|'contractor'): { person, people, engagement, compensation, offer, timesheet, payslip }`:
  - employee → Employee, Employees, Employment, Salary, Offer letter, Timesheet, Payslip;
  - contractor → Contractor, Contractors, Service engagement, Service fee, Service agreement, Service-hours statement, Payment confirmation.
- `attendanceRulesSchema` (zod) and `DEFAULT_ATTENDANCE_RULES`. `getAttendanceRules(): Promise<AttendanceRules>` parses the jsonb and merges defaults.
- `updateAttendanceRules(prev, form)` is admin-only.
- The directory gains a Type filter (All, Employees, Contractors). The new-person form and the profile gain an engagement-type select.
- Existing labels change to `terms()` where they name the person type: the profile header, the Offers tab label (`terms().offer` plural) and the staff Profile offer section title.

- [ ] Write tests:
  - `terms('contractor').offer === 'Service agreement'`;
  - `attendanceRulesSchema` rejects a negative tolerance and `minHours > maxHours`;
  - `getAttendanceRules` with `{}` equals the defaults.
  - Run them; they fail.
- [ ] Implement the migration, apply it, run `npm run db:types`, then implement the code.
- [ ] `npm test && npm run typecheck && npm run lint && npm run build`.
- [ ] Commit `feat: engagement type, person-type wording, People nav and attendance rule settings`.

### Task 2: Availability schema, RLS and RPCs
**Files:** migration `20261202000200_phase3_availability.sql`, `supabase/tests/007_availability.sql`.

**Produces:**
- Enum `availability_status ('pending','approved','rejected','changes_requested')`. `not_submitted` is derived from the absence of a submission.
- `availability_requests (id, period_start date, period_end date check (period_end = period_start + 13), message text, created_by, created_at)`. Admin creates; everyone active reads.
- `availability_submissions (id, employee_id, period_start, period_end check (period_end >= period_start and period_end - period_start <= 13), entry_tz text check in the two zones, status availability_status not null default 'pending', request_id null, reviewer_id, reviewed_at, review_reason text, created_at)`.
- `availability_windows (id, submission_id, work_date date, starts_at timestamptz, ends_at timestamptz check (ends_at > starts_at), unavailable boolean default false)`. Either a window or an unavailable marker: `check ((unavailable and starts_at is null and ends_at is null) or (not unavailable and starts_at is not null))`.
- View `effective_availability (employee_id, work_date, starts_at, ends_at, submission_id)`: per (employee, date), the windows of the **latest approved** submission covering that date. Unavailable markers produce no rows.
- RPCs:
  - `submit_availability(p_period_start date, p_period_end date, p_entry_tz text, p_windows jsonb, p_request_id uuid) returns uuid`. Callable by the employee themself. Validates that windows on the same date don't overlap and that `p_windows` items are `{work_date, starts_at, ends_at}` or `{work_date, unavailable:true}`. Inserts a submission plus windows atomically.
  - `review_availability(p_submission_id uuid, p_decision availability_status, p_reason text)` is admin only. A reason is required for `rejected` and `changes_requested`.
- RLS: employees select their own submissions and windows; admins select all. Inserts happen only via the RPC (no direct grants). Audit triggers on all three tables.

- [ ] pgTAP:
  - A submits and sees their own submission, but not B's.
  - Overlapping windows on one date → error.
  - A 15-day period → error.
  - An admin approve at aal2 works; at aal1 it is refused.
  - With an approved v1 and a pending v2 covering the same date, `effective_availability` returns v1's windows (Review Focus: pending never replaces approved).
  - Then approve v2 → v2's windows.
- [ ] Run it (RED), write the migration (GREEN), then `npm run db:types`, then commit `feat(db): availability submissions, windows, review and effective view`.

### Task 3: Time helpers (work date, zone conversion)
**Files:** `lib/time/work-date.ts`, `tests/unit/work-date.test.ts`.

**Produces:**
- `workDateFor(instant: Date, reportingTz: SupportedTimeZone): string` returns `yyyy-MM-dd`.
- `zonedTimeToUtc(date: string, time: 'HH:mm', tz): Date` handles DST.
- `windowMinutes(windows: {startsAt: Date; endsAt: Date}[]): number` is the union length with overlaps merged.

- [ ] Tests:
  - `workDateFor(new Date('2026-11-30T18:30:00Z'),'Asia/Dhaka') === '2026-12-01'`.
  - Melbourne 2026-10-04 09:00–17:00 → `zonedTimeToUtc` gives 2026-10-03T22:00Z to 2026-10-04T06:00Z, and `windowMinutes` = 480.
  - 2026-04-05 09:00–17:00 Melbourne → 480.
  - Overlapping windows are merged.
- [ ] RED, then GREEN, then commit `feat: work-date and zoned time helpers`.

### Task 4: Availability UI (staff and admin)
**Files:**
- `app/staff/(app)/availability/page.tsx`, `components/availability/{week-grid.tsx,window-editor.tsx,submission-status.tsx}`.
- `app/admin/(app)/availability/page.tsx`, `components/availability/{review-list.tsx,compare-view.tsx,request-period-dialog.tsx}`.
- `lib/availability/{actions.ts,queries.ts,schema.ts}`.
- `tests/unit/availability-schema.test.ts`.
- Nav: Staff and Admin add **Availability**.

**Behaviour:**
- **Staff:**
  - A Mon–Sun grid for the selected week, showing the entry time zone (the user's display zone, labelled).
  - Per date: add multiple windows, or mark the date unavailable. Omitted dates count as unavailable.
  - Actions: "Copy previous week" (from the latest submission, shifted 7 days) and "Submit for approval". If an admin has requested a 14-day period, the staff page shows that period instead.
  - A status badge per period, and a change request (a new submission for the same period).
  - "Your approved availability stays active until a new one is approved."
- **Admin:**
  - A list of pending submissions.
  - The compare view shows current-effective vs proposed per date.
  - Actions: Approve, Reject (with reason) and Request changes (with reason).
  - "Request availability" creates a 14-day request. Notifications arrive in Phase 4; for now, the staff page shows open requests.
- `availabilitySchema` (zod) validates `HH:mm`, `end > start` and no overlaps before calling the RPC.

- [ ] Unit tests for the schema (overlap and ordering).
- [ ] Implement.
- [ ] `npm test && npm run typecheck && npm run lint && npm run build`.
- [ ] Commit `feat(availability): weekly and fortnightly submission and admin review`.

### Task 5: Attendance schema and punch state machine
**Files:** migration `20261202000300_phase3_attendance.sql` (enables `btree_gist` and `pg_cron` in schema `extensions`), `supabase/tests/008_attendance.sql`.

**Produces:**
- `shifts (id, employee_id, work_date, clock_on_at, clock_off_at null, original_clock_on_at, original_clock_off_at, clock_on_explanation text, clock_off_explanation text, explanation_outstanding boolean default false, source text check in ('live','correction','import') default 'live', created_at)`. Constraints:
  - Partial unique `(employee_id) where clock_off_at is null`.
  - `exclude using gist (employee_id with =, tstzrange(clock_on_at, coalesce(clock_off_at,'infinity')) with &&)`.
  - `check (clock_off_at is null or clock_off_at > clock_on_at)`.
- `breaks (id, shift_id, start_at, end_at null, original_start_at, original_end_at)`:
  - Partial unique `(shift_id) where end_at is null`.
  - A trigger keeps a break inside its shift.
- Originals are immutable via trigger. They are set on insert, and `original_clock_off_at` is set once on the first clock-off.
- `attendance_events (id, employee_id, action text, idempotency_key text, result jsonb, created_at)`, unique `(employee_id, idempotency_key)`. Append-only.
- `attendance_days (employee_id, work_date, primary key both, status attendance_day_status, needs_evaluation boolean default true, current_version_id null)`.
- `attendance_day_versions (id, employee_id, work_date, evaluated_at, scheduled_min int, net_min int, break_min int, rule_results jsonb, status, approval_mode text check in ('auto','manual') null, approved_by uuid null, approved_at null)`.
- `attendance_corrections (id, shift_id null, break_id null, field text, before_value timestamptz, after_value timestamptz, reason text not null check (length(reason) between 5 and 500), actor_id, created_at)`.
- RPCs, all security definer, using `now()`:
  - `attendance_punch(p_action text, p_key text, p_end_open_break boolean default false) returns jsonb`.
    - Actions: `clock_on|start_break|end_break|clock_off`.
    - Requires `is_active_user()` and an employee caller.
    - Idempotency: an existing `(caller, key)` returns its stored `result`.
    - Locks the employee row and validates the transition. A `clock_off` while on break requires `p_end_open_break`; then the break and the shift close with the same timestamp.
    - The work date uses `org_settings.reporting_tz`.
    - Marks the `attendance_days` row `needs_evaluation`.
    - Returns `{state, shiftId, clockOnAt, breakStartAt, explanationRequired: 'clock_on'|'clock_off'|null}`. Tolerance is checked against `effective_availability` plus the rules. Missing availability means explanation is not required but the day gets flagged.
  - `attendance_explain(p_shift_id uuid, p_kind text, p_text text)`: own shift only, 1–1000 chars, clears `explanation_outstanding`.
  - `attendance_correct(p_shift_id uuid, p_field text, p_value timestamptz, p_reason text)`, plus a break variant: admin only. Writes the correction, updates the effective value and marks the day for re-evaluation.
- RLS: employees select their own shifts, breaks, days, versions and corrections; admins select all. No direct DML grants for authenticated.

- [ ] pgTAP:
  - Clock on twice with the same key → one shift and the same result.
  - Clock on twice with different keys → the second is refused (already working).
  - Break start/end, then clock off → closed.
  - Clock off while on break without the flag → refused; with it → both closed with equal timestamps.
  - Overnight 22:00–06:00 has work date = start date.
  - Overlapping inserts → refused.
  - Employee direct `update shifts` → permission denied.
  - Admin correction keeps the `original_*` values and writes a correction row.
  - Suspended user punch → refused.
- [ ] RED, then GREEN, then `db:types`, then commit `feat(db): attendance shifts, breaks, punch state machine and corrections`.

### Task 6: Rules engine (pure)
**Files:** `lib/attendance/rules.ts`, `tests/unit/attendance-rules.test.ts`.

**Produces:** `evaluateDay(input: { shifts: {clockOnAt: Date; clockOffAt: Date | null; breaks: {startAt: Date; endAt: Date | null}[]; explanationOutstanding: boolean}[]; windows: {startsAt: Date; endsAt: Date}[]; rules: AttendanceRules; now: Date }): DayEvaluation`, where `DayEvaluation = { status: 'in_progress'|'pending_review'|'approved'|'incomplete'; scheduledMin; netMin; breakMin; ruleResults: {rule: 'clock_on'|'clock_off'|'duration'|'absolute'|'coverage'|'validity'; passed: boolean; detail: string}[] }`.

Semantics are exactly design §9:
- Shifts associate with the windows they overlap.
- Rules 1 and 2 use the first and last associated window.
- Rule 5 is evaluated per working interval (shift minus breaks); a break may span a gap.
- The day is `in_progress` while a shift or break is open and the missing threshold hasn't passed, then `incomplete`.
- Missing windows → `pending_review`.

Tests (R§24 verbatim cases, plus the Review Focus cases):
- 09:00 on, 12:00–13:00 break, 17:00 off → net 420, break 60.
- Clock-on 08:30 and 09:30 pass; 09:31 fails.
- Clock-off 16:30 and 17:30 pass.
- An 8 h schedule accepts 7–9 h.
- Absolute range enabled: exactly 5 h and 10 h pass; 4:59 and 10:01 fail.
- No windows → pending_review.
- An open shift past the threshold → incomplete.
- Two shifts 09–12 and 13–17 against windows 09–12 and 13–17 → approved, net 420.
- A break spanning a gap passes; working inside the gap fails coverage.
- Overnight shift.
- DST window (from Task 3).

- [ ] RED, then GREEN, then commit `feat(attendance): pure day rules engine with R§24 cases`.

### Task 7: Evaluation service, approvals queue data, cron sweep
**Files:**
- `lib/attendance/evaluate.ts` (`evaluateWorkday(client, employeeId, workDate)`).
- Migration `20261202000400_phase3_jobs.sql`: SQL function `flag_missing_clock_offs()`, a pg_cron schedule every 10 min, and `approve_attendance_day` / `reject_attendance_day` admin RPCs.
- `app/api/cron/attendance/route.ts` (bearer `CRON_SECRET`; evaluates `needs_evaluation` days, at most 200 per call).
- `tests/integration/attendance-evaluate.test.ts`.

**Behaviour:**
- `evaluateWorkday`:
  1. Loads shifts, breaks and effective windows, then calls `evaluateDay`.
  2. Inserts a version, updates `attendance_days.status/current_version_id`, and clears `needs_evaluation`.
  3. If the status is approved, it sets `approval_mode='auto'`.
  - It is called after every clock_off, correction and explanation. Phase 4 ties in availability approval for affected dates; here, `review_availability` already marks affected days `needs_evaluation`. Add that to the Task 2 RPC if it is missing.
- **Official approved figures** = the latest version with `approved_at` not null. An un-approved newer version is shown as "unresolved revision".
- **Manual approval:** `approve_attendance_day(employee, date)` (admin) stamps the current version `manual`, but is refused when the status is `incomplete`. `reject_attendance_day(employee, date, reason)` likewise.
- **Missing clock-offs:** `flag_missing_clock_offs()` marks days of open shifts past the threshold as `incomplete` (status only; it never fabricates a clock-off).

- [ ] Integration tests:
  - The R§24 day auto-approves.
  - A day with a 09:31 clock-on goes to pending_review.
  - Admin approve → manual mode.
  - Correcting the clock-on to 09:00 → a new version (auto-approved), with the prior approved version still present (Review Focus 4: official = latest approved).
  - Correcting an approved day to an invalid state → the old approved version is still official, and the new one is unresolved.
  - `flag_missing_clock_offs` marks an old open shift's day incomplete.
- [ ] RED, then GREEN, then commit `feat(attendance): day evaluation, approvals, missing clock-off sweep`.

### Task 8: Staff attendance UI and Home dashboard
**Files:**
- `app/staff/(app)/attendance/page.tsx`, `components/attendance/{punch-panel.tsx,explanation-dialog.tsx,live-timer.tsx,history-table.tsx}`.
- `lib/attendance/actions.ts` (`punch`, `explain`).
- Modify `app/staff/(app)/page.tsx` (Home: the punch panel first, today's availability, net time and break time).
- Nav: Staff **Attendance**.

**Behaviour:**
- The primary button changes with state: Clock On / Start Break + Clock Off / End Break + Clock Off.
- The client generates the idempotency key per press. The button is disabled until the server responds, and the request is retried with the same key on a network error.
- Live timers are derived from the server timestamps and refetched on focus.
- A clock-off during a break shows the confirm "You're on a break. Clock off and end the break now?"
- When `explanationRequired` is set, a modal shows "You are clocking on outside your approved availability. Please provide a reason." (or the clock-off variant). Dismissing it leaves the explanation outstanding, shown as a dashboard item.
- History: the last 14 work dates, with status badges and auto/manual approval.
- Mobile first: the button is full-width and at least 56 px tall.

- [ ] Run the build.
- [ ] Manual smoke test on PORT=3100, against John's seed account.
- [ ] Commit `feat(attendance): staff punch panel, timers, explanations and history`.

### Task 9: Admin attendance, approvals and corrections
**Files:**
- `app/admin/(app)/attendance/page.tsx` (live table, 30 s refresh).
- `app/admin/(app)/approvals/page.tsx`, with tabs Attendance exceptions and Availability (moved from Task 4's list; that page keeps its link).
- `components/attendance/{live-table.tsx,exception-row.tsx,correction-dialog.tsx,day-detail.tsx}`.
- The Overview "Action required" gains "Attendance exceptions (N)", and its counts gain Working now / On break.
- Nav: Admin **Attendance**, **Approvals**.

**Behaviour:**
- **Exception detail shows:** availability, actual punches, breaks, scheduled, net, difference, the failed rules, the explanation and (Phase 4) the related work update.
- **Actions:** Approve, Reject (with reason), Request correction (status `correction_requested`; the note is visible to the staff member) and Correct a punch (with a mandatory reason).
- **Corrections list:** original, corrected, actor, time and reason.

- [ ] Run the build.
- [ ] Manual smoke test.
- [ ] Commit `feat(attendance): admin live attendance, approvals queue and corrections`.

### Task 10: E2E, docs, checklist
**Files:** `e2e/phase3-*.spec.ts`, README (attendance rules, cron secret, pg_cron note), `docs/checklist.md`.

**e2e:**
- Submit availability → admin approves.
- Clock on (double click → one shift), start break, end break, clock off.
- A next-day test is impossible in real time, so shift-time assertions use admin correction or seeded past shifts via the service client, then the evaluation endpoint.
- Clock-on outside the window → the explanation modal.
- An admin exception approve/correct flow.
- A second device context sees the same open shift.

Run e2e on port 3200 with the origin env overrides, because the user's dev server holds 3000.

- [ ] All suites green.
- [ ] Commit `test: Phase 3 end-to-end coverage, README and checklist`.

## Execution order
- Task 1 → (Tasks 2 and 3 in parallel) → Task 4 → Task 5 → Task 6 (can run in parallel with Task 5) → Task 7 → (Tasks 8 and 9 in parallel) → Task 10.
- Phase 4 runs in parallel on its own branch.

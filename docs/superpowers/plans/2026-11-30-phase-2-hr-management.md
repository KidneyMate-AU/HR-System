# Phase 2 — HR Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The administrator can create employees, who activate their accounts through an emailed link and complete onboarding. The admin manages the employee directory and profiles, keeps private employment documents, and generates, emails and tracks KidneyMate offer letters, which employees can view and accept.

**Architecture:** This builds on Phase 1's single Next.js app with two portals.
- **Database work:** all employee and HR data lives in Postgres with RLS. Employees change their own data only through `SECURITY DEFINER` RPCs that whitelist fields. Auth-admin operations (create user, ban, password, sessions) run in server actions with the service-role client, after `requireAdmin()`.
- **Files:** they live in private Supabase Storage buckets.
  - Browsers upload directly through server-issued signed upload URLs, which avoids Netlify's 6 MB function body limit.
  - Downloads go through short-lived signed URLs, issued after a server-side permission check.
- **Email:** sent via Resend behind a wrapper with a "not configured" state. When it is not configured, the admin gets a copyable link instead.

**Tech Stack:**
- Phase 1 stack: Next.js 16.4, React 19.3, Tailwind 4, shadcn/ui (base-nova), Supabase (`@supabase/ssr` 0.12, supabase-js 2.119), zod 4, react-hook-form, Vitest 5, pgTAP, Playwright 1.65.
- New: `resend@6`, `@react-pdf/renderer@4`, `marked@18` (lexer only, no HTML output).

**Spec:**
- Design: `docs/superpowers/specs/2026-11-30-kidneymate-hr-platform-design.md` (§5 accounts and auth; §6 data model and storage; §11 HR, offers).
- Requirements: `docs/requirements.md` (cited `R§n`; this phase covers R§4, R§5, R§6, R§7).
- Phase 1 plan, whose Global Constraints still apply: `docs/superpowers/plans/2026-11-30-phase-1-foundation.md`.

## Global Constraints

Everything in the Phase 1 Global Constraints still applies, plus:

- **Server-side enforcement.** Permissions are enforced on the server and in the database (`R§3`).
  - Every new table enables RLS in the migration that creates it.
  - New functions get explicit `grant execute` (default privileges are revoked since `20261130000200`).
- **Service role.** The service-role client (`createAdminSupabase()`) is used only in server code, only after `requireAdmin()` or a verified token, and never to read data on behalf of an employee without an explicit ownership check.
- **Employee lifecycle.** Employees cannot register (`R§4`).
  - **Username:** full name without spaces (`generateUsername`).
  - **Initial password:** equal to the username.
  - **Invited** accounts are banned in Supabase Auth (`ban_duration: "876000h"`) until activation, so the predictable password is never usable.
  - **Suspended and archived** accounts are banned again, and all their sessions are revoked.
- **Tokens.** Activation tokens are 32 random bytes (base64url). Only `sha256(token)` hex is stored.
  - Activation: single use, expires after **72 h**.
  - Admin-issued password reset: single use, expires after **1 h**.
  - Issuing a new token of the same kind for a user invalidates the earlier one.
- **Passwords.** New passwords are at least **12** characters, at most 128, and must not contain the username lower-cased.
  - Employees get exactly one self-service change, at activation (`self_password_changes_used` 0 → 1).
  - Later changes happen only through an admin-issued reset link (`R§4`).
- **Account statuses** are exactly `invited`, `onboarding`, `active`, `suspended`, `archived`.
  - Allowed transitions:
    - `invited` → `onboarding`, at activation.
    - `onboarding` → `active`, when the admin approves onboarding.
    - `active` | `onboarding` → `suspended`.
    - `suspended` → its previous status (`active` or `onboarding`).
    - any status except `archived` → `archived`.
    - `archived` → nothing.
  - History is preserved; rows are never deleted.
- **Employment type** is exactly `full_time`, `part_time`, `casual`, `contractor`, `intern`. Labels: Full-time, Part-time, Casual, Contractor, Intern.
- **Compensation** is `numeric(12,2)` plus an ISO-4217 3-letter currency (default `AUD`) plus a period of exactly `hourly`, `monthly` or `annual`.
- **Document types** are exactly `resume`, `offer_letter`, `employment_agreement`, `contractor_agreement`, `nda`, `identification`, `other`.
  - Allowed MIME types: `application/pdf`, `image/png`, `image/jpeg`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`. Maximum **10 MB**. These are enforced by the bucket config *and* checked before issuing an upload URL.
- **Avatars:** `image/png` or `image/jpeg`, at most **2 MB**.
- **Offer status** is exactly `draft`, `issued`, `accepted`, `declined`.
  - An acceptance records the exact version id and a timestamp.
  - UI copy says "Accept offer" / "Decline offer", never "sign" (`R§7`).
- **Merge fields** in offer and email templates use `{{snake_case}}`. Values are escaped before rendering: markdown special characters in offers, HTML in emails. Unknown fields render as an empty string and are listed as a warning in the preview.
- **Email unavailable.** When `RESEND_API_KEY` or `RESEND_FROM` is unset, the email wrapper returns `{ sent: false, reason: "not_configured" }`.
  - Callers then show the admin a one-time copyable link labelled exactly "Email isn't configured — copy this link and send it privately."
  - Nothing ever fails silently.
- **No placeholders.** No placeholder pages and no non-functional buttons.
  - Admin nav gains **Employees**: order `Overview`, `Employees`, `Settings`.
  - Staff nav is unchanged (Home, Profile). Onboarding is a forced flow, not a nav item.
- **Audit.** Every new HR table gets the Phase 1 `audit_row_change` trigger, except `auth_tokens`: never log token hashes.
- **Local tooling.**
  - Local Supabase API is `127.0.0.1:55321` and the DB is `55322`.
  - Apply migrations with `supabase migration up --local`.
  - Run pgTAP via psql, as in README "Testing": `supabase test db` cannot mount `/Volumes/Jarvis`.
  - Never run `supabase db reset` without the user's approval, because it wipes local data.
- **Commits** end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A reused, expired, tampered or superseded activation or reset link** should be refused with the generic message "This link is invalid or has expired. Ask your administrator for a new one." It must change nothing and reveal nothing about the account. Tests are in Task 3 (unit and integration) and Task 5 (e2e).
2. **An employee reading another employee's document** by guessing a document id or storage path must be denied. The server returns no signed URL, and RLS returns no row. Tests are in Task 1 (pgTAP) and Task 7 (integration).
3. **An employee suspended or archived while signed in on another device** must lose access on their next request. Their sessions are revoked, sign-in is refused, and the ban holds. Tests are in Task 4 (integration) and Task 11 (e2e).
4. **Uploading a disallowed file** (a `.exe` renamed to `.pdf` with MIME `application/x-msdownload`, or a 15 MB PDF) must be refused before any upload URL is issued, with a clear inline message. Tests are in Task 7 (unit and integration).
5. **An employee accepting an offer after the admin re-issued a newer version** must have the stale accept refused with "This offer has been updated. Please review the latest version." Only the current issued version can be accepted. Tests are in Task 1 (pgTAP) and Task 9 (integration).

---

## File map

```
supabase/migrations/20261201000100_phase2_hr.sql      schema, RLS, RPCs, buckets, seeds (templates)
supabase/tests/004_phase2_rls.sql                     pgTAP for the above
lib/database.types.ts                                 generated (supabase gen types)
lib/supabase/{server,admin}.ts                        typed with Database (modify)
lib/email/{send.ts,templates.ts,merge.ts}             Resend wrapper, template rendering, merge fields
lib/tokens/tokens.ts                                  create/verify/consume hashed tokens
lib/employees/{schema.ts,actions.ts,account-actions.ts,queries.ts,labels.ts}
lib/auth/activation-actions.ts                        activate + reset-password (staff)
lib/documents/{rules.ts,actions.ts,queries.ts}        upload/download/visibility/versions
lib/onboarding/{schema.ts,actions.ts}
lib/offers/{markdown.ts,pdf.tsx,actions.ts,queries.ts}
app/admin/(app)/employees/{page.tsx,new/page.tsx,[id]/page.tsx}
app/admin/(app)/employees/[id]/offers/[offerId]/page.tsx
app/staff/(auth)/{activate,reset-password}/page.tsx
app/staff/(onboarding)/onboarding/page.tsx            outside the (app) shell, own layout
app/staff/(app)/profile/page.tsx                      (modify) documents + offers sections
app/api/documents/[versionId]/route.ts                signed-URL redirect after permission check
components/employees/*  components/documents/*  components/onboarding/*  components/offers/*
components/settings/{templates-tab.tsx,integrations-tab.tsx,logo-upload.tsx}
e2e/phase2-*.spec.ts
```

---

### Task 1: Phase 2 schema, RLS, RPCs, storage buckets and generated types

**Files:**
- Create: `supabase/migrations/20261201000100_phase2_hr.sql`, `supabase/tests/004_phase2_rls.sql`, `lib/database.types.ts`
- Modify: `lib/supabase/server.ts`, `lib/supabase/admin.ts`, `lib/supabase/admin-config.ts` (add the `Database` generic), `package.json` (script `db:types`)

**Interfaces — produces (schema `public`):**

Enums:
- `employment_type ('full_time','part_time','casual','contractor','intern')`
- `compensation_period ('hourly','monthly','annual')`
- `document_type ('resume','offer_letter','employment_agreement','contractor_agreement','nda','identification','other')`
- `offer_status ('draft','issued','accepted','declined')`
- `token_kind ('activation','password_reset')`

`app_users` add:
- `status_before_suspension account_status null`

`employees` add these columns, all nullable unless stated:

| Group | Columns |
|---|---|
| Personal | `preferred_name text`, `phone text`, `date_of_birth date` |
| Address | `address_line1 text`, `address_line2 text`, `city text`, `state_region text`, `postcode text`, `country text` (ISO-3166 alpha-2) |
| Links and photo | `linkedin_url text`, `portfolio_url text`, `avatar_path text` |
| Employment | `employment_type employment_type`, `end_date date`, `weekly_hours numeric(5,2) check (weekly_hours between 0 and 168)`, `probation_months int check (probation_months between 0 and 24)` |
| Compensation | `compensation_amount numeric(12,2) check (compensation_amount >= 0)`, `compensation_currency char(3) not null default 'AUD' check (compensation_currency ~ '^[A-Z]{3}$')`, `compensation_period compensation_period` |
| Onboarding | `onboarding_submitted_at timestamptz`, `onboarding_correction_note text`, `onboarding_draft jsonb not null default '{}'` |

Tables:
- `auth_tokens (id uuid pk, user_id uuid not null references app_users(id), kind token_kind not null, token_hash text not null unique, expires_at timestamptz not null, used_at timestamptz, created_by uuid, created_at timestamptz default now())`
  - Partial unique index on `(user_id, kind) where used_at is null`.
  - RLS enabled, no policies, no grants to anon or authenticated. Service role only.
- `employee_documents (id uuid pk, employee_id uuid not null references employees(id), type document_type not null, title text not null check (length(title) between 1 and 120), visible_to_employee boolean not null default false, current_version_id uuid null, created_by uuid, created_at, updated_at)`
- `employee_document_versions (id uuid pk, document_id uuid not null references employee_documents(id), version_no int not null, storage_path text not null unique, mime_type text not null, size_bytes bigint not null check (size_bytes between 1 and 10485760), uploaded_by uuid not null, created_at timestamptz default now(), unique (document_id, version_no))`
  - FK `employee_documents.current_version_id` references `employee_document_versions(id)`, deferrable.
- `offer_letter_templates (id uuid pk, name text not null unique, body_md text not null, is_default boolean not null default false, created_at, updated_at)`
  - Partial unique index on `(is_default) where is_default`.
- `offer_letters (id uuid pk, employee_id uuid not null references employees(id), status offer_status not null default 'draft', current_version_id uuid null, responded_version_id uuid null, responded_at timestamptz, created_by uuid not null, created_at, updated_at)`
- `offer_letter_versions (id uuid pk, offer_id uuid not null references offer_letters(id), version_no int not null, body_md text not null, document_version_id uuid not null references employee_document_versions(id), issued_by uuid not null, issued_at timestamptz not null default now(), unique (offer_id, version_no))`
- `email_templates (key text pk check (key in ('account_activation','password_reset','offer_letter_issued')), subject text not null, body_md text not null, updated_at, updated_by uuid)`

Seeds in the migration (production defaults):
- The 3 email templates, with the default copy in Task 2.
- One offer template, `name 'Standard offer'`, `is_default true`, with the body in Task 9.

Storage buckets, inserted into `storage.buckets` with `public = false`:
- `hr-documents`: `file_size_limit 10485760`, `allowed_mime_types` = the four document MIME types above.
- `avatars`: `file_size_limit 2097152`, `allowed_mime_types {image/png,image/jpeg}`.
- No `storage.objects` policies for anon or authenticated. All access goes through the service role plus signed URLs.

RLS policies:

| table | select | insert/update/delete |
|---|---|---|
| employee_documents | `is_admin() or (employee_id = auth.uid() and is_active_user() and visible_to_employee)` | `is_admin()` (no delete) |
| employee_document_versions | `is_admin() or exists(select 1 from employee_documents d where d.id = document_id and d.employee_id = auth.uid() and d.visible_to_employee and is_active_user())` | `is_admin()` insert only |
| offer_letter_templates | `is_admin()` | `is_admin()` |
| offer_letters | `is_admin() or (employee_id = auth.uid() and is_active_user() and status <> 'draft')` | `is_admin()` |
| offer_letter_versions | `is_admin() or exists(offer of auth.uid() with status <> 'draft')` | `is_admin()` insert only |
| email_templates | `is_admin()` | `is_admin()` update only |

Functions (`security definer`, `set search_path = ''`, EXECUTE granted only to `authenticated`, each checks `auth.uid()` and `is_active_user()`):

- `public.update_my_profile(p jsonb) returns void`
  - Updates only these keys on the caller's `employees` row: `preferred_name`, `phone`, `date_of_birth`, `address_line1`, `address_line2`, `city`, `state_region`, `postcode`, `country`, `linkedin_url`, `portfolio_url`.
  - Any other key raises `22023` "field not editable".
  - URLs must match `^https?://`. `country` must match `^[A-Z]{2}$`.
- `public.save_onboarding_draft(p jsonb) returns void`
  - Sets `onboarding_draft = p` for the caller.
  - Only allowed while `app_users.status = 'onboarding'` and `onboarding_submitted_at is null`; otherwise raises `42501`.
- `public.submit_onboarding() returns void`
  - Caller status must be `onboarding` and not yet submitted.
  - Applies `onboarding_draft` through the same whitelist as `update_my_profile`, sets `onboarding_submitted_at = now()`, and clears `onboarding_correction_note`.
  - Raises `23502` "missing required field" unless the draft has `phone`, `address_line1`, `city`, `country` and `date_of_birth`, plus at least one `resume` document for the caller.
- `public.respond_to_offer(p_offer_id uuid, p_version_id uuid, p_accept boolean) returns void`
  - The offer must belong to the caller.
  - `status` must be `issued`, else `P0001` "offer is not awaiting a response".
  - `p_version_id` must equal `current_version_id`, else `P0001` "This offer has been updated. Please review the latest version."
  - Sets `status = accepted|declined`, `responded_version_id = p_version_id`, `responded_at = now()`.
- `public.revoke_user_sessions(p_user uuid) returns void`
  - Deletes from `auth.sessions` and `auth.refresh_tokens` for that user.
  - EXECUTE granted **only to `service_role`**.

Audit trigger `audit_row_change` goes on `employee_documents`, `employee_document_versions`, `offer_letter_templates`, `offer_letters`, `offer_letter_versions` and `email_templates`. The existing `employees`/`app_users` triggers already cover their new columns.

`lib/database.types.ts` is generated by `npm run db:types` (= `supabase gen types typescript --local > lib/database.types.ts`). `createServerSupabase(): Promise<SupabaseClient<Database>>` and `createAdminSupabase(): SupabaseClient<Database>` become typed. Fix any type errors this surfaces in Phase 1 code, with no behaviour change.

- [ ] **Step 1: Write `supabase/tests/004_phase2_rls.sql`** (pgTAP; reuse the `tests.create_user` / `tests.authenticate_as` helpers; insert fixture employees TST101/TST102 under service role). Assertions:
  - Employee A can't see employee B's document, even when it is `visible_to_employee = true` → 0 rows.
  - Employee A sees their own document only when `visible_to_employee = true`.
  - Employee A inserting into `employee_documents` → `throws_ok '42501'`.
  - Employee A `select * from offer_letters` where A's only offer is `draft` → 0 rows. After it is set to `issued` → 1 row.
  - `respond_to_offer` with a stale version id → `throws_ok 'P0001'`, message containing `has been updated`. With the current version → status `accepted` and `responded_version_id` set.
  - `respond_to_offer` on B's offer as A → `throws_ok 'P0001'` or `'42501'`, and B's offer unchanged.
  - `update_my_profile('{"compensation_amount": 1}')` → `throws_ok '22023'`. `update_my_profile('{"phone":"+61 400 000 000"}')` → A's phone updated.
  - `update_my_profile('{"linkedin_url":"javascript:alert(1)"}')` → throws.
  - `submit_onboarding()` without a resume → `throws_ok '23502'`.
  - `authenticated` selecting from `auth_tokens` → permission denied. Executing `revoke_user_sessions` → permission denied.
  - A suspended employee's `update_my_profile` → throws `42501`.
  - Buckets `hr-documents` and `avatars` exist with `public = false` and the exact size limits.
- [ ] **Step 2:** Run the pgTAP files via psql (README "Testing"). The new file fails.
- [ ] **Step 3:** Write the migration. Apply it with `supabase migration up --local`. Run `npm run db:types`. Type the clients.
- [ ] **Step 4:** Run all pgTAP files (no `not ok`), plus `npm run typecheck && npm test && npm run test:integration`. All pass.
- [ ] **Step 5:** Commit: `feat(db): Phase 2 HR schema, documents, offers, tokens, RPCs and generated types`.

### Task 2: Email wrapper and template rendering

**Files:**
- Create: `lib/email/merge.ts`, `lib/email/templates.ts`, `lib/email/send.ts`, `tests/unit/email-merge.test.ts`, `tests/unit/email-send.test.ts`
- Modify: `.env.example` (`RESEND_API_KEY`, `RESEND_FROM` now marked Phase 2)

**Interfaces — produces:**
- `renderMergeFields(template: string, values: Record<string, string | null | undefined>, escape: (s: string) => string): { text: string; unknownFields: string[] }`
  - Fields match `/{{\s*([a-z][a-z0-9_]*)\s*}}/g`.
  - A missing or null value → `""`; an unknown field is also listed in `unknownFields`.
- `escapeHtml(s: string): string` (escapes `& < > " '`)
- `escapeMarkdown(s: string): string` (backslash-escapes `\ * _ [ ] ( ) # + - . ! | > ~ ``` and leading digits followed by `.`)
- `type EmailTemplateKey = 'account_activation' | 'password_reset' | 'offer_letter_issued'`
- `EMAIL_TEMPLATE_FIELDS: Record<EmailTemplateKey, string[]>`:
  - `account_activation` = `['employee_name','org_name','activation_link','expires_in']`
  - `password_reset` = `['employee_name','org_name','reset_link','expires_in']`
  - `offer_letter_issued` = `['employee_name','org_name','job_title','offer_link']`
- `DEFAULT_EMAIL_TEMPLATES: Record<EmailTemplateKey, { subject: string; body_md: string }>`. Exact defaults (Task 1's migration seeds the same text):
  - `account_activation`:
    - subject `Activate your {{org_name}} account`
    - body `Hi {{employee_name}},\n\nYour {{org_name}} staff account is ready. Activate it within {{expires_in}}:\n\n{{activation_link}}\n\nIf you weren't expecting this, you can ignore this email.`
  - `password_reset`:
    - subject `Reset your {{org_name}} password`
    - body `Hi {{employee_name}},\n\nYour administrator has issued a password reset. Set a new password within {{expires_in}}:\n\n{{reset_link}}`
  - `offer_letter_issued`:
    - subject `Your offer from {{org_name}}`
    - body `Hi {{employee_name}},\n\nYour offer for the {{job_title}} position is attached and available in the staff portal:\n\n{{offer_link}}`
- `renderEmail(key: EmailTemplateKey, values): Promise<{ subject: string; html: string; text: string }>`
  - Loads the template via the service client; falls back to `DEFAULT_EMAIL_TEMPLATES` if the row is missing.
  - Values are HTML-escaped in `html` and raw in `text`.
  - `html` is a minimal inline-styled layout: org name header, paragraphs, links made clickable.
  - Uses no `marked` HTML output, only a paragraph/line split.
- `type SendResult = { sent: true; id: string } | { sent: false; reason: 'not_configured' | 'failed'; message?: string }`
- `sendEmail(input: { to: string; subject: string; html: string; text: string; attachments?: { filename: string; content: Buffer }[] }): Promise<SendResult>`
  - Returns `not_configured` when `RESEND_API_KEY` or `RESEND_FROM` is unset.
  - Catches Resend errors → `failed`.
  - Never logs addresses or bodies.
- `isEmailConfigured(): boolean`

- [ ] **Step 1: Write failing tests.**
  - `renderMergeFields('Hi {{ employee_name }}', {employee_name:'<b>Ann</b>'}, escapeHtml).text` → `'Hi &lt;b&gt;Ann&lt;/b&gt;'`.
  - An unknown `{{salary}}` → `text` has `''` in its place and `unknownFields` = `['salary']`.
  - `escapeMarkdown('*Bold* [x](y)')` → `'\\*Bold\\* \\[x\\]\\(y\\)'`.
  - `sendEmail` with the env unset → `{sent:false, reason:'not_configured'}`, using `vi.stubEnv`.
  - `sendEmail` with the env set and the `resend` module mocked to reject → `{sent:false, reason:'failed'}`. Mocked to resolve `{data:{id:'e1'}}` → `{sent:true,id:'e1'}`.
- [ ] **Step 2:** `npm test`. The new tests fail.
- [ ] **Step 3:** Install `resend@6`. Implement the three modules.
- [ ] **Step 4:** `npm test && npm run typecheck`. All pass.
- [ ] **Step 5:** Commit: `feat(email): Resend wrapper with not-configured state and escaped merge fields`.

### Task 3: Hashed single-use tokens

**Files:**
- Create: `lib/tokens/tokens.ts`, `tests/unit/tokens.test.ts`, `tests/integration/tokens.test.ts`

**Interfaces — produces** (server-only; service client inside):
- `TOKEN_TTL: Record<'activation'|'password_reset', number>` = `{ activation: 72*3600*1000, password_reset: 3600*1000 }`
- `hashToken(token: string): string` (sha256 hex)
- `issueToken(userId: string, kind: 'activation'|'password_reset', createdBy: string): Promise<{ token: string; expiresAt: Date }>`
  - Marks any unused token of the same user and kind as `used_at = now()` first (superseded), then inserts.
- `type TokenCheck = { ok: true; tokenId: string; userId: string } | { ok: false }`
- `checkToken(token: string, kind): Promise<TokenCheck>`
  - Fails when the row is not found, used, expired, or of the wrong kind.
  - Does not consume the token.
- `consumeToken(tokenId: string): Promise<boolean>`
  - Atomic `update … set used_at = now() where id = $1 and used_at is null returning id`. Returns false if already consumed.
- `INVALID_LINK_MESSAGE = "This link is invalid or has expired. Ask your administrator for a new one."`

- [ ] **Step 1: Write failing tests.**
  - Unit: `hashToken('abc')` = `'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'`.
  - Integration, against TST fixture users created and cleaned up by the test:
    - Issue → check ok.
    - Consume → true. A second consume → false. Check after consuming → `{ok:false}`.
    - Issue twice → the first token now fails its check (superseded).
    - An expired token → fails. Set `expires_at` in the past via the service client.
    - An activation token checked as `password_reset` → fails.
    - The token string never appears in `auth_tokens` (`select count(*) where token_hash = '<raw token>'` = 0).
- [ ] **Step 2:** Run. They fail.
- [ ] **Step 3:** Implement with `crypto.randomBytes(32).toString('base64url')`.
- [ ] **Step 4:** `npm test && npm run test:integration`. Pass.
- [ ] **Step 5:** Commit: `feat(auth): hashed single-use activation and reset tokens`.

### Task 4: Employee creation and account management (admin server)

**Files:**
- Create: `lib/employees/schema.ts`, `lib/employees/labels.ts`, `lib/employees/account-service.ts`, `lib/employees/actions.ts`, `lib/employees/account-actions.ts`, `tests/unit/employee-schema.test.ts`, `tests/integration/employee-accounts.test.ts`

**Interfaces:**
- Consumes:
  - `generateUsername` (Phase 1); `issueToken`, `INVALID_LINK_MESSAGE` (Task 3).
  - `renderEmail`, `sendEmail` (Task 2); `requireAdmin`, `ActionResult` (Phase 1).
  - `revoke_user_sessions` RPC (Task 1).
- Produces:
  - `newEmployeeSchema` (zod):
    - `fullName` trimmed 2–120; `email` (lower-cased); `employeeCode` `/^[A-Z0-9-]{2,20}$/` (upper-cased);
    - `jobTitle` 1–120; `departmentId` uuid; `startDate` ISO date.
  - `employmentDetailsSchema` (zod):
    - `jobTitle`, `departmentId`, `employmentType`, `startDate`;
    - `endDate` (optional, ≥ startDate); `weeklyHours` 0–168;
    - `compensationAmount` ≥ 0; `compensationCurrency` `/^[A-Z]{3}$/`; `compensationPeriod`; `probationMonths` 0–24.
  - `EMPLOYMENT_TYPE_LABELS`, `COMPENSATION_PERIOD_LABELS`, `STATUS_LABELS` (`invited: 'Invited'`, `onboarding: 'Onboarding'`, `active: 'Active'`, `suspended: 'Suspended'`, `archived: 'Archived'`), `DOCUMENT_TYPE_LABELS`.
  - `type LinkDelivery = { emailed: true } | { emailed: false; link: string }`
  - `createEmployee(prev, form): Promise<ActionResult & { employeeId?: string; delivery?: LinkDelivery }>`
    1. `requireAdmin()` and validate.
    2. Load lower-cased usernames, then `generateUsername`.
    3. `auth.admin.createUser({ email, password: username, email_confirm: true, ban_duration: '876000h' })`.
    4. Insert `app_users` (role `employee`, status `invited`) and `employees`.
    5. On failure, roll back the auth user.
    6. `issueToken(…,'activation')`, then send the activation email with `activation_link = ${NEXT_PUBLIC_STAFF_ORIGIN}/activate?token=…` and `expires_in = '72 hours'`.
    - Errors (exact copy): duplicate email → "An account with that email already exists." Duplicate employee code → "That employee ID is already in use." A non-Latin-only name throws inside `generateUsername` → "Enter the name using English letters (A–Z) so a username can be created."
  - `resendActivation(employeeId: string): Promise<ActionResult & { delivery?: LinkDelivery }>`. Only for status `invited`.
  - `sendPasswordReset(employeeId: string): Promise<ActionResult & { delivery?: LinkDelivery }>`
    - Only for status `onboarding` or `active`.
    - Issues a `password_reset` token. The link is `${STAFF_ORIGIN}/reset-password?token=…`, with `expires_in = '1 hour'`.
  - `setAccountStatus(employeeId: string, next: 'active'|'suspended'|'archived'|'restore'): Promise<ActionResult>`. Enforces the Global Constraints transitions:
    - **suspend:** save `status_before_suspension`, set status, `auth.admin.updateUserById(id,{ban_duration:'876000h'})`, `rpc('revoke_user_sessions')`.
    - **restore:** status = `status_before_suspension`, unban (`ban_duration:'none'`).
    - **archive:** ban and revoke.
    - **active:** only from `onboarding` with `onboarding_submitted_at` set (onboarding approval); unban is not needed.
  - `updateEmploymentDetails(employeeId: string, prev, form): Promise<ActionResult>` uses the admin's user client (RLS).
  - `updatePersonalDetailsAsAdmin(employeeId: string, prev, form): Promise<ActionResult>`. Same fields as the `update_my_profile` whitelist, via the admin user client.

- [ ] **Step 1: Write failing tests.**
  - Unit:
    - `newEmployeeSchema` accepts the fixture. It rejects `employeeCode 'emp 1'` and `fullName 'A'`.
    - `employmentDetailsSchema` rejects `endDate < startDate`, `weeklyHours 200` and `compensationCurrency 'aud'`.
  - Integration: the domain logic is factored into exported service-client functions so it can be tested without a Next request. `createEmployeeRecord(client, input, createdBy)` and `changeAccountStatus(client, employeeId, next)` live in `lib/employees/account-service.ts`, and the server actions are thin wrappers. Tests:
    - Creating "Test Person" → username `TestPerson` (or a suffixed one), status `invited`. Password sign-in with username-as-password fails (banned).
    - A duplicate email → error.
    - Suspend an active fixture employee who has a live session (sign in first with the anon client). After suspension, `refreshSession()` fails and `signInWithPassword` fails. Restore → sign-in works again.
    - Archive, then `restore` → error "Archived accounts can't be restored."
    - `active` from `invited` → error.
  - Clean up every created user (app_users and employees rows first, then the auth user) in `afterAll`.
- [ ] **Step 2:** Run. They fail.
- [ ] **Step 3:** Implement `lib/employees/account-service.ts` plus the actions.
- [ ] **Step 4:** `npm test && npm run test:integration`. Pass.
- [ ] **Step 5:** Commit: `feat(employees): create employees, activation links and account status management`.

### Task 5: Activation and password reset (staff pages)

**Files:**
- Create: `lib/auth/activation-actions.ts`, `lib/auth/password-policy.ts`, `app/staff/(auth)/activate/page.tsx`, `app/staff/(auth)/reset-password/page.tsx`, `components/auth/set-password-form.tsx`, `tests/unit/password-policy.test.ts`, `e2e/phase2-activation.spec.ts`
- Modify: `proxy.ts` and `lib/portal.ts`, so staff `/activate` and `/reset-password` are public paths

**Interfaces:**
- Consumes: `checkToken`, `consumeToken`, `INVALID_LINK_MESSAGE` (Task 3); `revoke_user_sessions` (Task 1); `checkRateLimit` (Phase 1).
- Produces:
  - `passwordProblems(password: string, username: string): string[]`. Exact messages:
    - "Use at least 12 characters."
    - "Use no more than 128 characters."
    - "Don't include your username."
  - `activateAccount(prev, form): Promise<ActionResult>`. Fields: `token`, `username`, `password`, `confirmPassword`.
    1. Rate limit `activate:<ip>` 10/900.
    2. `checkToken(token,'activation')`.
    3. The username must match the token user's username, case-insensitive; otherwise return `INVALID_LINK_MESSAGE`.
    4. Check passwords match ("Passwords don't match.") and `passwordProblems`.
    5. `consumeToken`. If false, return `INVALID_LINK_MESSAGE`.
    6. Unban, set the password, `self_password_changes_used = 1`, status `onboarding`.
    7. `signInWithPassword` via the server client, then `redirect('/onboarding')`.
  - `resetPassword(prev, form): Promise<ActionResult>`. Fields: `token`, `password`, `confirmPassword`.
    1. Rate limit `reset:<ip>` 10/900.
    2. `checkToken(token,'password_reset')`; the user's status must be `onboarding|active`.
    3. Check passwords and policy, then `consumeToken`.
    4. Set the password, `rpc('revoke_user_sessions')`, then `signInWithPassword` and `redirect('/')`.
- **Pages:** the auth-card layout from Phase 1. Copy:
  - Activate page: title "Activate your account", lead "Confirm your username and choose a password."
  - Reset page: title "Choose a new password".
  - An invalid token on GET → the card shows `INVALID_LINK_MESSAGE` and no form. Use `checkToken` in the page.

- [ ] **Step 1: Write failing tests.**
  - Unit `passwordProblems`:
    - `'short'` → includes "Use at least 12 characters."
    - `'JohnSmithIsGreat1'` with username `JohnSmith` → includes "Don't include your username."
    - `'correct horse battery'` → `[]`.
  - e2e (`phase2-activation.spec.ts`). Create the employee with the Task 4 service function, and issue the token with `issueToken` directly to get the raw link:
    - Open the link → enter the username plus a new password → lands on `/onboarding`.
    - Reusing the same link → `INVALID_LINK_MESSAGE`.
    - A tampered token → `INVALID_LINK_MESSAGE`.
    - The wrong username → `INVALID_LINK_MESSAGE`, and the token is still unused (it works afterwards with the right username).
    - Password reset: issue a token for JohnSmith, open `/reset-password?token`, set a new password → lands on Home. An earlier context signed in as John is now signed out (reload → `/login`).
    - Afterwards restore John's seed password via the admin API.
    - Clean up all created users.
- [ ] **Step 2:** Run (`npm test`, `npx playwright test e2e/phase2-activation.spec.ts`). They fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** The full unit suite plus this e2e file pass.
- [ ] **Step 5:** Commit: `feat(auth): employee activation and admin-issued password reset`.

### Task 6: Employees directory and profile (admin UI)

**Files:**
- Create: `lib/employees/queries.ts`, `app/admin/(app)/employees/page.tsx`, `app/admin/(app)/employees/new/page.tsx`, `app/admin/(app)/employees/[id]/page.tsx`, `components/employees/{employee-table.tsx,new-employee-form.tsx,link-delivery-notice.tsx,personal-details-form.tsx,employment-details-form.tsx,account-panel.tsx,status-badge.tsx}`, `tests/unit/employee-queries.test.ts`
- Modify: `components/shell/nav-config.ts` (Employees with `UsersIcon`, between Overview and Settings) and `tests/unit/nav-config.test.ts`

**Interfaces:**
- Consumes: the Task 4 actions, schemas and labels.
- Produces:
  - `listEmployees(filter: { q?: string; status?: AccountStatus | 'all'; departmentId?: string }): Promise<EmployeeListRow[]>`
    - `EmployeeListRow = { id; employeeCode; fullName; preferredName; username; jobTitle; departmentName; status; startDate }`.
    - Default filter: excludes `archived`.
    - `q` matches name, username, employee code or job title (case-insensitive `ilike`; escape `%` and `_`).
  - `getEmployeeProfile(id: string): Promise<EmployeeProfile | null>` returns all employee columns, app_user status, username, email (via the service client after `requireAdmin`) and department.
  - `buildEmployeeSearchFilter(q: string): string` is a pure function that escapes `%`, `_` and `,` for the PostgREST `or` filter. It is unit-tested.
- **Pages:**
  - **Directory:**
    - `h1` "Employees" and a "New employee" button.
    - A search input that updates `?q=` (debounced 300 ms); filters Status (All active, Invited, Onboarding, Active, Suspended, Archived) and Department.
    - A compact table: Name (preferred name in muted text), Employee ID, Job title, Department, Status badge, Start date.
    - Empty state: "No employees match these filters."
  - **New employee:** the `newEmployeeSchema` form. On success it navigates to the profile. When email isn't configured, it first shows `LinkDeliveryNotice` (copy button plus the exact label from Global Constraints).
  - **Profile:**
    - Header: name, status badge, username, employee ID.
    - Tabs: `Personal`, `Employment`, `Documents` (Task 7 fills it), `Offers` (Task 9 fills it), `Account`.
      - Until Tasks 7 and 9 land, those two tabs are **not rendered**. No placeholder tabs.
    - **Account panel:**
      - Status actions follow the allowed transitions (confirm dialogs for suspend and archive).
      - "Resend activation link" (invited); "Send password reset link" (onboarding/active).
      - Shows the Discord link status as "Not linked" text only, until Phase 5.
- Status badge colours: invited = neutral, onboarding = blue, active = green, suspended = amber, archived = muted. Never red (red is reserved for genuine unresolved exceptions, `R§12`).

- [ ] **Step 1: Write failing tests.**
  - `buildEmployeeSearchFilter('50%_off,x')` escapes to `'50\\%\\_off\\,x'` inside each `ilike` clause.
  - Nav test: `ADMIN_NAV` labels = `['Overview','Employees','Settings']`.
- [ ] **Step 2:** Run. They fail.
- [ ] **Step 3:** Implement the queries, pages and components.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run lint && npm run build`. Then a manual smoke run:
  - Create an employee → the profile shows Invited and the copy-link notice.
  - Search finds them.
  - Suspend and restore an active fixture user.
  - Clean up.
- [ ] **Step 5:** Commit: `feat(employees): directory, new-employee form and admin profile`.

### Task 7: Private documents (upload, versions, visibility, download)

**Files:**
- Create: `lib/documents/rules.ts`, `lib/documents/actions.ts`, `lib/documents/queries.ts`, `app/api/documents/[versionId]/route.ts`, `components/documents/{document-list.tsx,upload-dialog.tsx,version-history.tsx}`, `components/employees/avatar-upload.tsx`, `tests/unit/document-rules.test.ts`, `tests/integration/documents.test.ts`
- Modify: the admin profile page (add the `Documents` tab and avatar upload); `app/staff/(app)/profile/page.tsx` (add a "Documents" section listing visible documents, plus the employee's own avatar upload)

**Interfaces:**
- Produces:
  - `DOCUMENT_MIME_TYPES` (the four from Global Constraints), `MAX_DOCUMENT_BYTES = 10485760`, `AVATAR_MIME_TYPES`, `MAX_AVATAR_BYTES = 2097152`.
  - `validateUpload(input: { mimeType: string; sizeBytes: number; fileName: string }, kind: 'document'|'avatar'): string | null`. Returns an error message or null. Exact messages:
    - "That file type isn't allowed. Upload a PDF, Word document, PNG or JPEG."
    - "Photos must be PNG or JPEG."
    - "Files must be 10 MB or smaller."
    - "Photos must be 2 MB or smaller."
    - The extension must match the MIME type (`.pdf` ↔ pdf, `.docx` ↔ word, `.png`, `.jpg`/`.jpeg`).
  - `documentStoragePath(employeeId: string, documentId: string, versionNo: number, ext: string): string` = `${employeeId}/${documentId}/v${versionNo}.${ext}`.
  - `prepareDocumentUpload(input: { employeeId: string; documentId?: string; type: DocumentType; title: string; mimeType: string; sizeBytes: number; fileName: string }): Promise<ActionResult & { uploadUrl?: string; token?: string; path?: string; pendingId?: string }>`
    - Admin can upload for any employee.
    - An employee can only upload type `resume` for themselves, and only while status is `onboarding` or `active`.
    - Validates, then `storage.from('hr-documents').createSignedUploadUrl(path)`.
  - `finalizeDocumentUpload(pendingId: string): Promise<ActionResult & { documentId?: string; versionId?: string }>`
    1. Verify the object exists (`storage.list`) and its size and MIME match.
    2. Insert the document row if new (employee uploads → `visible_to_employee = true`).
    3. Insert a version with the next `version_no` and set `current_version_id`, in one RPC or a transaction via the service client.
    - The `pendingId` is a signed opaque value: HMAC with `APP_ENCRYPTION_KEY` over `{path, employeeId, documentId, type, title, uploaderId, exp: 15 min}`. The client can't forge it.
  - `setDocumentVisibility(documentId: string, visible: boolean): Promise<ActionResult>` (admin).
  - `listDocuments(employeeId: string): Promise<DocumentRow[]>` uses the user client (RLS decides).
  - `GET /api/documents/[versionId]?disposition=inline|attachment`:
    1. Load the version through the **user's** client. Not visible under RLS → 404.
    2. Otherwise create a 60 s signed URL via the service client and respond 302 to it.
  - Avatars use the same prepare/finalize pair with kind `avatar` and path `${employeeId}/avatar-${Date.now()}.${ext}`. They update `employees.avatar_path`. Display goes through `/api/avatars/[employeeId]`: the same permission check (admin, or self) plus a signed URL.
- **UI:**
  - **Admin Documents tab:** a list grouped by type, showing title, current version number, uploaded date, a visibility switch and actions (Preview inline, Download, Upload new version, History).
  - **Upload dialog:** type, title, file input, progress bar (XHR upload progress), inline validation messages.
  - **Staff Profile "Documents":** a read-only list of visible documents with Preview and Download.
  - Empty states: "No documents yet." (admin) / "No documents have been shared with you yet." (staff).

- [ ] **Step 1: Write failing tests.**
  - Unit `validateUpload`:
    - `{mimeType:'application/x-msdownload', sizeBytes:1000, fileName:'cv.pdf'}` → the type message.
    - A 15 MB PDF → "Files must be 10 MB or smaller."
    - `cv.pdf` with MIME `image/png` → the type message.
    - A 1 MB `photo.jpg` `image/jpeg` as avatar → `null`.
  - Integration:
    - The admin prepares, uploads with `uploadToSignedUrl` (supabase-js) and finalizes a fixture PDF for employee A → version 1. A second upload → version 2, and `current_version_id` points at v2.
    - Employee A's client can't see the document until it is made visible, then can.
    - Employee B's client gets 0 rows for A's version id.
    - Calling the download route's permission helper (`resolveDownload(versionId)`, exported and testable with an injected client) as B → `null`.
    - Uploading a 15 MB buffer straight to a forged path with the bucket → rejected by the storage size limit.
    - A tampered `pendingId` → error.
    - Cleanup removes the storage objects and rows.
- [ ] **Step 2:** Run. They fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test && npm run test:integration && npm run build`. Then a manual smoke run: upload, preview, toggle visibility, then the staff view.
- [ ] **Step 5:** Commit: `feat(documents): private employee documents with versions, visibility and signed downloads`.

### Task 8: Employee onboarding flow and admin review

**Files:**
- Create: `lib/onboarding/schema.ts`, `lib/onboarding/actions.ts`, `app/staff/(onboarding)/layout.tsx`, `app/staff/(onboarding)/onboarding/page.tsx`, `components/onboarding/{onboarding-stepper.tsx,personal-step.tsx,documents-step.tsx,review-step.tsx}`, `components/employees/onboarding-review.tsx`, `tests/unit/onboarding-schema.test.ts`
- Modify: `app/staff/(app)/layout.tsx` (redirects), the admin profile page (onboarding review panel), `app/admin/(app)/page.tsx` (Overview "Action required"), `app/staff/(app)/profile/page.tsx` (employee self-edit of personal details via `update_my_profile`)

**Interfaces:**
- Consumes: the `save_onboarding_draft`, `submit_onboarding` and `update_my_profile` RPCs (Task 1); `prepareDocumentUpload`/`finalizeDocumentUpload` (Task 7); `setAccountStatus(…,'active')` (Task 4).
- Produces:
  - `onboardingPersonalSchema` (zod):
    - Required: `phone` (7–20 chars, `+`, digits, spaces), `dateOfBirth` (age 15–100 at today), `addressLine1` 1–120, `city` 1–80, `country` (alpha-2 from `COUNTRY_OPTIONS`, starting with AU and BD).
    - Optional: `preferredName` ≤ 60, `addressLine2`, `stateRegion`, `postcode` ≤ 12, `linkedinUrl` and `portfolioUrl` (http/https).
  - Draft keys are snake_case, matching the RPC whitelist. `toDraft(input)` / `fromDraft(json)` are pure mappers and unit-tested.
  - `saveOnboardingDraft(values): Promise<ActionResult>`. Autosaves on step change and every 20 s if dirty.
  - `submitOnboarding(): Promise<ActionResult>` maps `23502` → "Complete the required fields and upload your resume before submitting."
  - `requestOnboardingCorrections(employeeId: string, note: string): Promise<ActionResult>` (admin):
    - Sets `onboarding_correction_note` and `onboarding_submitted_at = null`.
    - Note 5–1000 chars.
  - `approveOnboarding(employeeId)` = `setAccountStatus(employeeId,'active')`.
- **Routing:**
  - The staff `(app)` layout redirects `status = onboarding` users to `/onboarding`. Exception: when `onboarding_submitted_at` is set, they may use Home and Profile, and Home shows the banner "Your onboarding details have been submitted and are awaiting review."
  - The `(onboarding)` layout requires an employee with status `onboarding`. Others are redirected to `/`.
- **Stepper:** Personal details → Documents (resume upload required; optional "other supporting documents" via the same upload with type `other`) → Review & submit.
  - Shows the admin's correction note at the top when present.
  - Availability is added as a step in Phase 3 (controller ruling: the scheduling UI doesn't exist yet).
  - After submit → `/`, with the banner.
- **Admin:**
  - The profile shows an "Onboarding" panel while the status is onboarding: the submitted details, documents, and "Approve" / "Request corrections".
  - Overview gains an "Action required" list: "Onboarding awaiting review (N)" linking to `/employees?status=onboarding`; "Invited, not yet activated (N)".
  - Rows with 0 items are hidden. If both are 0, show "Nothing needs your attention."

- [ ] **Step 1: Write failing tests.**
  - Unit:
    - `onboardingPersonalSchema` rejects `phone 'abc'`, a DOB making the person 10, and `linkedinUrl 'ftp://x'`.
    - `fromDraft(toDraft(x))` deep-equals `x`.
  - e2e (folded into Task 11's spec file): see Task 11.
- [ ] **Step 2:** Run. They fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run lint && npm run build`. Then a manual smoke run: activate an employee → onboarding → save draft → reload keeps values → submit → admin requests corrections → employee sees the note → resubmit → admin approves → employee status active.
- [ ] **Step 5:** Commit: `feat(onboarding): employee onboarding stepper and admin review`.

### Task 9: Offer letters (templates, editor, PDF, issue, email, respond)

**Files:**
- Create: `lib/offers/markdown.ts`, `lib/offers/merge-values.ts`, `lib/offers/pdf.tsx`, `lib/offers/actions.ts`, `lib/offers/queries.ts`, `components/offers/{offer-list.tsx,offer-editor.tsx,offer-preview.tsx,offer-response.tsx}`, `app/admin/(app)/employees/[id]/offers/[offerId]/page.tsx`, `tests/unit/offer-markdown.test.ts`, `tests/unit/offer-merge.test.ts`, `tests/integration/offers.test.ts`
- Modify: the admin profile (add the `Offers` tab); `app/staff/(app)/profile/page.tsx` ("Offer letter" section)

**Interfaces:**
- Consumes: `renderMergeFields`, `escapeMarkdown`, `renderEmail`, `sendEmail` (Task 2); document storage helpers (Task 7); the `respond_to_offer` RPC (Task 1).
- Produces:
  - `type OfferBlock = { kind: 'heading'; level: 1|2|3; text: Inline[] } | { kind: 'paragraph'; text: Inline[] } | { kind: 'list'; ordered: boolean; items: Inline[][] } | { kind: 'rule' }` with `Inline = { text: string; bold?: boolean; italic?: boolean }`.
  - `parseOfferMarkdown(md: string): OfferBlock[]` uses `marked.lexer`.
    - Supports headings 1–3, paragraphs, bold/italic, ordered/unordered lists and `---`.
    - Drops everything else (HTML, links become plain text, images, code). Raw HTML is never rendered.
  - `OFFER_MERGE_FIELDS = ['employee_name','employee_address','job_title','employment_type','department','commencement_date','compensation','working_hours','probation_period','employment_conditions','signatory_name','signatory_title','company_name','company_details','offer_date']`
  - `offerMergeValues(profile: EmployeeProfile, org: OrgSettingsRow, today: Date): Record<string,string>`
    - Formatting: compensation `AUD 85,000.00 per year`; hours `38 hours per week`; probation `6 months` or `None`; dates `1 December 2026` (en-AU).
    - `employment_conditions` defaults to `''` (the admin writes it in the editor).
  - `OfferDocument({ blocks, branding, logoDataUrl? })`: react-pdf `<Document>`, A4, a header with the org logo or name, a footer with company details. It uses no external fonts (Helvetica).
  - `renderOfferPdf(md: string, branding): Promise<Buffer>`
  - Default template body (seeded by Task 1). The **exact text**, each line a paragraph:
    ```
    # Offer of Employment

    {{offer_date}}

    {{employee_name}}
    {{employee_address}}

    Dear {{employee_name}},

    We are pleased to offer you the position of **{{job_title}}** in our {{department}} team at {{company_name}}.

    ## Key terms

    - Employment type: {{employment_type}}
    - Commencement date: {{commencement_date}}
    - Compensation: {{compensation}}
    - Working hours: {{working_hours}}
    - Probation period: {{probation_period}}

    {{employment_conditions}}

    Please review this offer and accept it through the KidneyMate staff portal.

    Yours sincerely,

    {{signatory_name}}
    {{signatory_title}}
    {{company_name}}
    ```
  - Actions (admin unless noted):
    - `createOfferDraft(employeeId: string, templateId?: string): Promise<ActionResult & { offerId?: string }>`. Merges the values with `escapeMarkdown` into `offer_letter_drafts.body_md` (admin-only table, ruling after Task 1 review).
    - `saveOfferDraft(offerId: string, bodyMd: string): Promise<ActionResult>`. Body is at most 20 000 chars. Allowed while `draft`, or while `issued`; editing an issued offer prepares the next version.
    - `previewOffer(bodyMd: string): Promise<{ blocks: OfferBlock[]; unknownFields: string[] }>`
    - `issueOffer(offerId: string): Promise<ActionResult & { delivery?: { emailed: boolean } }>`
      1. Render the PDF from `offer_letter_drafts.body_md`.
      2. Store it as a new `employee_documents` version of type `offer_letter`, titled `Offer letter`, `visible_to_employee = true`. One document per offer, reused for later versions.
      3. Insert an `offer_letter_versions` row; set `status = 'issued'` and `current_version_id`.
      4. Email the `offer_letter_issued` template with the PDF attached and `offer_link = ${STAFF_ORIGIN}/profile#offer`.
      - Re-issuing an issued offer creates version n+1. A pending response then applies only to the newest version.
      - Re-issuing is refused for accepted or declined offers: "This offer has already been answered."
    - `respondToOffer(offerId, versionId, accept)` (employee) calls the RPC, mapping P0001 messages verbatim.
    - `saveOfferTemplate(id | null, name, bodyMd)` and `setDefaultOfferTemplate(id)` power the Settings → Templates tab (Task 10).
- **UI:**
  - **Admin Offers tab:** list (status badge, latest version, issued date, response and time) and "New offer".
  - **Editor page:** a textarea editor on the left and a live preview on the right (the blocks rendered as React elements, styled like the PDF). Warnings for unknown merge fields; a "Preview PDF" button (opens the rendered PDF inline); "Issue offer" with a confirm dialog.
  - **Staff Profile "Offer letter":** shows the latest issued version (inline PDF link via the documents route), the status and, while issued, "Accept offer" / "Decline offer" with confirm dialogs. Afterwards: "You accepted this offer on {date}." / "You declined this offer on {date}."

- [ ] **Step 1: Write failing tests.**
  - Unit markdown:
    - `parseOfferMarkdown('# T\n\n**Bold** text\n\n- a\n- b\n\n<script>x</script>')` → `[heading T, paragraph [Bold(bold), ' text'], list [a,b]]`. No block contains `<script>`.
    - `[link](http://x)` → plain text `link`.
  - Unit merge:
    - `offerMergeValues` formats `{compensation_amount:85000, compensation_currency:'AUD', compensation_period:'annual'}` → `'AUD 85,000.00 per year'`.
    - A name `**Evil**` merged with `escapeMarkdown`, then parsed → the inline text is `**Evil**` with no bold.
  - Integration:
    - The admin creates a draft for fixture employee A, then issues it → version 1, document version 1, a PDF object exists (size > 1000 bytes, starts with `%PDF`).
    - Editing and re-issuing → version 2. Employee A responding with v1 → error containing "has been updated". With v2 → accepted.
    - Employee B can't see A's offer.
    - Re-issuing after acceptance → "This offer has already been answered."
    - Email is not configured in the test env → `delivery.emailed === false`.
- [ ] **Step 2:** Run. They fail.
- [ ] **Step 3:** Install `@react-pdf/renderer@4` and `marked@18`. Implement.
  - Mark `@react-pdf/renderer` in `next.config.ts` `serverExternalPackages` if the build needs it. Check `node_modules/next/dist/docs` for the current option name.
- [ ] **Step 4:** `npm test && npm run test:integration && npm run build`. Then a manual smoke run: issue → the PDF opens → the staff accept.
- [ ] **Step 5:** Commit: `feat(offers): offer letter templates, editor, PDF generation, issue and employee response`.

### Task 10: Settings — templates, integrations status and logo

**Files:**
- Create: `components/settings/templates-tab.tsx`, `components/settings/integrations-tab.tsx`, `components/settings/logo-upload.tsx`, `lib/settings/template-actions.ts`, `tests/integration/template-actions.test.ts`
- Modify: `app/admin/(app)/settings/page.tsx` (tabs: `Organisation`, `Departments`, `Templates`, `Integrations`); `lib/branding.ts` (logo URL helper); `app/admin/(app)/page.tsx` (the Resend setup row reflects `isEmailConfigured()`)

**Interfaces:**
- Consumes: `EMAIL_TEMPLATE_FIELDS`, `DEFAULT_EMAIL_TEMPLATES`, `isEmailConfigured`, `sendEmail` (Task 2); the offer template actions (Task 9); avatar-style signed uploads (Task 7) into a new path `org/logo-<ts>.<ext>` in the `avatars` bucket.
- Produces:
  - `updateEmailTemplate(key: EmailTemplateKey, subject: string, bodyMd: string): Promise<ActionResult>`. Subject 1–200, body 1–10 000. Unknown merge fields are rejected: "Unknown field {{x}}. Available: …".
  - `resetEmailTemplate(key)` restores `DEFAULT_EMAIL_TEMPLATES`.
  - `sendTestEmail(): Promise<ActionResult>`. Sends `account_activation` with sample values to the signed-in admin's email. Not configured → `{ok:false, error:'Email isn't configured. Set RESEND_API_KEY and RESEND_FROM.'}`.
  - `getLogoDataUrl(): Promise<string | null>`. Fetches the logo via the service client for PDF embedding (≤ 2 MB).
- **UI:**
  - **Templates tab:** the three email templates (subject plus body, available fields shown as chips, Reset to default), and the offer templates list (edit, set default, new).
  - **Integrations tab:** rows for Resend (Configured / Awaiting configuration, "Send test email"), Google Drive (Awaiting configuration — Phase 4) and Discord (Awaiting configuration — Phase 5). Static rows, no dead links.
  - **Organisation tab** gains logo upload/replace/remove with a preview. The logo is used in offer PDFs and the shell header (replacing the org-name text when present).

- [ ] **Step 1: Write failing tests** (integration, aal2 admin client as in Phase 1 `settings-actions.test.ts`; exercise the service functions behind the actions):
  - Updating the `account_activation` subject persists.
  - A body with `{{salary}}` is rejected with the exact message prefix "Unknown field {{salary}}".
  - Reset restores the default subject.
  - An employee client updating `email_templates` → 0 rows.
- [ ] **Step 2:** Run. They fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test && npm run test:integration && npm run lint && npm run build`.
- [ ] **Step 5:** Commit: `feat(settings): email and offer templates, integrations status and organisation logo`.

### Task 11: Phase 2 end-to-end tests, docs and checklist

**Files:**
- Create: `e2e/phase2-employees.spec.ts`, `e2e/phase2-onboarding-offer.spec.ts`
- Modify: `e2e/helpers.ts` (helpers to create and clean up an employee and fetch a raw activation link), `README.md` (Phase 2 usage, Resend setup, storage buckets), `docs/checklist.md` (Phase 2 items with their covering tests)

**Interfaces:**
- Consumes everything above. The e2e flows run with email **not configured** (the test env has no `RESEND_*`), so links come from the copy-link notice.

- [ ] **Step 1: Write `phase2-employees.spec.ts`.**
  - The admin creates "E2E Person" → the profile shows `Invited` and the copy-link notice containing `/activate?token=`.
  - The directory search `e2e person` finds the row.
  - Suspend an active employee while their staff session is open in another context → the employee's next navigation lands on `/login`. Sign-in shows "Incorrect username or password." Restore.
  - Archive → the row disappears from the default list and appears under the Archived filter.
  - Clean up.
- [ ] **Step 2: Write `phase2-onboarding-offer.spec.ts`.**
  - Admin creates an employee → copies the link → the employee activates → the onboarding stepper.
  - Submit without a resume → "Complete the required fields and upload your resume before submitting."
  - Upload a small fixture PDF (`e2e/fixtures/resume.pdf`) → submit → the banner.
  - Admin requests corrections → the employee sees the note → resubmits → admin approves → the employee's Home shows no banner.
  - Admin creates an offer → issues it → the employee's Profile shows the offer → Accept → "You accepted this offer on".
  - The admin offer list shows Accepted.
  - Uploading `e2e/fixtures/not-allowed.exe` as a document → the type error message.
  - Clean up the users, storage objects and rows.
- [ ] **Step 3:** Run `npx playwright test`, all specs and both projects. Everything passes.
- [ ] **Step 4:** Update README:
  - Resend: create an API key, verify the domain, set `RESEND_FROM`.
  - The fallback behaviour when Resend isn't configured.
  - Storage buckets created by migration.
  - `npm run db:types`.
- [ ] **Step 5:** Update `docs/checklist.md`: Phase 2 items ticked with their test files, Resend "awaiting configuration (falls back to copy link)", and the test counts.
- [ ] **Step 6:** Final verification:
  - lint, typecheck, `npm test`, `npm run test:integration`;
  - all pgTAP via psql;
  - `npx playwright test`;
  - `npm run build`.
- [ ] **Step 7:** Commit: `test: Phase 2 end-to-end coverage, README and checklist`.

---

## Execution order and parallelism

1. Task 1.
2. Tasks 2 and 3 in parallel.
3. Then Task 4.
4. Tasks 5 and 6 in parallel.
5. Then Task 7.
6. Tasks 8 and 10 in parallel. Task 10's offer-template UI waits for Task 9, so Task 10 builds email templates, integrations and the logo first, and wires the offer templates after Task 9 merges.
7. Then Task 9.
8. Then Task 11.

## Controller rulings recorded in this plan
- **Onboarding without availability.** The onboarding "Initial availability" step (`R§5`) moves to Phase 3, where the scheduling UI is built.
- **Admin notification of onboarding submission** (`R§5`) is the Overview "Action required" list in Phase 2. The in-app notification centre comes in Phase 4.
- **Activation check.** Activation requires the token plus the correct username, not the predictable initial password. The account stays banned until activation, so that password is never usable. This supersedes the design §5 wording "token and username + initial password", with the same intent.
- **Password changes.** The employee-initiated password-reset *request* (`R§4` steps 1–2) belongs to the Requests module (Phase 4). Phase 2 delivers the admin-issued reset link (steps 3–6).
- **No document checksums.** The sha256 checksum per document version (design §6) is dropped. Storage size, MIME and the immutable version rows suffice. The offer's exact version is tracked by `offer_letter_versions`.

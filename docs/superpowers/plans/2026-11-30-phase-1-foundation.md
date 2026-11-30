# Phase 1 — Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A running Next.js app that serves the Admin and Staff portals from one codebase on two hostnames. It has a Supabase schema foundation with database-enforced permissions, working sign-in (staff by username; admin by email + mandatory TOTP), persistent sessions, the shared design system, and both portal shells with real Phase 1 pages (Admin: Overview setup status + Settings → Organisation/Departments; Staff: Home + Profile).

**Architecture:** A single Next.js App Router app. `proxy.ts` maps `admin.*` → `/admin/*` and everything else → `/staff/*`, and refreshes Supabase sessions. Supabase Postgres holds all data, with RLS on every table. Security helpers are `SECURITY DEFINER` functions with `search_path = ''`. The server uses three Supabase clients: browser, server (user JWT) and admin (service role, server-only).

**Tech Stack:**
- Next.js 16.4 (App Router, TypeScript strict), React 19.3
- Tailwind CSS 4.3, shadcn/ui (CLI 4.x)
- `@supabase/ssr` 0.12, `@supabase/supabase-js` 2.119
- zod 4, react-hook-form 7
- Vitest 5, pgTAP (`supabase test db`), Playwright 1.65, `otpauth` (TOTP in tests)
- `tsx` (scripts)

**Spec:** `docs/superpowers/specs/2026-11-30-kidneymate-hr-platform-design.md` (design) and `docs/requirements.md` (requirements, cited `R§n`).

## Global Constraints

- **Server-side security:**
  - Permissions are enforced on the server and in the database, not only in navigation (`R§3`).
  - Every table gets RLS enabled in the same migration that creates it.
  - The service-role key is imported only from `lib/supabase/admin.ts`, which begins with `import "server-only"`.
- **Secrets:**
  - No secrets in git. `.env.local` is gitignored, and `.env.example` lists names only.
  - Never log passwords, tokens or personal data.
- **No public registration:** Supabase top-level `[auth] enable_signup = false`, which blocks sign-up for every provider (`R§4`). `[auth.email] enable_signup` stays `true`: in the CLI config it enables the email provider itself, which password sign-in needs. On the hosted project, "Allow new users to sign up" is off and the Email provider is on (see README, "Hosted Supabase settings").
- **Time zones:** `Asia/Dhaka` and `Australia/Melbourne` are the only supported zones. The reporting zone defaults to `Asia/Dhaka` (`R§16`).
- **Account statuses** (exact values): `invited`, `onboarding`, `active`, `suspended`, `archived` (`R§6`).
- **Initial departments** (exact names): `Development`, `UX Design`, `Customer Experience`, `Operations`, `Management` (`R§6`).
- **Sessions:**
  - Access-token (JWT) expiry is 600 s.
  - Staff auth cookies last 30 days (`maxAge` 2592000, refreshed on use).
  - Admin sessions are signed out after 12 h without a request.
  - Auth cookies are host-only (no `domain` attribute).
- **No placeholders (`R§25`):** no non-functional buttons or placeholder pages. Navigation only lists sections that exist; later phases add their entries.
- **Confirmed feedback (`R§21`):** UI success feedback appears only after the server confirms.
- **Commits:** a local git repo, a commit per task, never pushed. Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Username typed with different case or spaces** (`johnsmith`, `JohnSmith`). It should sign in; the lookup is case-insensitive and trimmed. Test → Task 5.
2. **An employee session reaching the admin host, or admin credentials used on the staff login.** Both must be refused, and the employee lands on the admin login page. Test → Task 9.
3. **Path smuggling:** `staff.localhost:3000/admin/settings` or `admin.localhost:3000/staff`. Both must return 404, never the other portal's page. Test → Task 4.
4. **Admin returns after more than 12 h idle with a still-valid refresh token.** They must be signed out and sent to `/login?reason=timeout`. Test → Task 4 (unit) + Task 9 (e2e cookie manipulation).
5. **Brand accent set to a CSS-injection string** (`red;}body{display:none`). The server action and the DB check constraint must both reject it. Test → Task 7 (unit) + Task 2 (pgTAP).

---

## File map

```
proxy.ts                         host → portal rewrite, session refresh, admin idle timeout
lib/portal.ts                    resolvePortal(), rewritePath() — pure
lib/supabase/{browser,server,admin}.ts
lib/auth/guards.ts               requireAdmin(), requireEmployee(), getCurrentAppUser()
lib/auth/actions.ts              signInStaff, signInAdmin, signOut (server actions)
lib/auth/username.ts             generateUsername() — pure (used by admin script now, employee creation in Phase 2)
lib/rate-limit.ts                checkRateLimit() — wraps DB fn
lib/time/zones.ts                SUPPORTED_TIMEZONES, isSupportedTimeZone(), formatInZone()
lib/settings/schema.ts           zod schemas for org settings + departments
lib/settings/actions.ts          updateOrganisation, createDepartment, renameDepartment, setDepartmentArchived, setDisplayTimeZone
lib/admin/bootstrap.ts           createAdminAccount()
scripts/create-admin.ts          CLI wrapper (npm run admin:create)
app/layout.tsx                   fonts, brand CSS var, Toaster
app/admin/(auth)/login, mfa      admin sign-in + MFA enrol/challenge
app/admin/(app)/layout.tsx       AdminShell (requireAdmin)
app/admin/(app)/page.tsx         Overview: setup status
app/admin/(app)/settings/…       organisation + departments
app/staff/(auth)/login
app/staff/(app)/layout.tsx       StaffShell (requireEmployee)
app/staff/(app)/page.tsx         Home
app/staff/(app)/profile/page.tsx Profile
components/ui/*                  shadcn primitives
components/shell/{admin-shell,staff-shell,nav-config,timezone-select,user-menu,live-clock}.tsx
supabase/config.toml, migrations/20261130000100_foundation.sql, seed.sql
supabase/tests/{000_helpers,001_rls,002_rate_limit}.sql
tests/unit/*.test.ts  tests/integration/*.test.ts  e2e/*.spec.ts
README.md  docs/checklist.md  .env.example
```

---

### Task 1: Project scaffold and tooling

**Files:**
- Create: the Next.js app at the repo root (`package.json`, `tsconfig.json`, `next.config.ts`, `app/`), `.gitignore`, `.env.example`, `vitest.config.ts`, `tests/unit/smoke.test.ts`, `components.json`, `components/ui/*`
- Keep: `docs/` (already present)

**Interfaces:**
- Produces npm scripts: `dev`, `build`, `lint`, `typecheck` (`tsc --noEmit`), `test` (vitest unit), `test:integration`, `test:db` (`supabase test db`), `test:e2e` (playwright), `admin:create` (`tsx scripts/create-admin.ts`).
- Produces the `@/*` path alias at the repo root.

- [ ] **Step 1:** `git init -b main`. Scaffold with `npx create-next-app@16.4.6 . --ts --tailwind --eslint --app --no-src-dir --import-alias "@/*" --use-npm --turbopack`. The existing `docs/` folder must survive; if the CLI refuses a non-empty dir, scaffold into a temp dir in the scratchpad and move the files in.
- [ ] **Step 2:** Turn on `"strict": true` and `"noUncheckedIndexedAccess": true` in `tsconfig.json`.
- [ ] **Step 3: Install dependencies.**
  - Runtime: `@supabase/ssr@0.12.7 @supabase/supabase-js@2.119.2 zod@4 react-hook-form@7 @hookform/resolvers server-only`
  - Dev: `vitest@5 @vitest/coverage-v8 tsx @playwright/test@1.65 otpauth dotenv`
- [ ] **Step 4:** `npx shadcn@4 init` (neutral base colour, CSS variables). Then add: `button input label form card dialog alert-dialog dropdown-menu select sheet separator skeleton table tabs badge sonner tooltip avatar sidebar`.
- [ ] **Step 5:** Write `vitest.config.ts`.
  - `projects`: `unit` (`tests/unit/**`, node env) and `integration` (`tests/integration/**`, loads `.env.local` via dotenv, `testTimeout` 20000).
  - The `@` alias resolves to the root.
- [ ] **Step 6:** Write `tests/unit/smoke.test.ts` asserting `1 + 1 === 2`. Run `npm test`; expect 1 passed.
- [ ] **Step 7:** Write `.env.example`, names only, with one comment line each.
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  - `NEXT_PUBLIC_ADMIN_ORIGIN`, `NEXT_PUBLIC_STAFF_ORIGIN`, `CRON_SECRET`, `APP_ENCRYPTION_KEY`
  - The future integration keys (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_PICKER_API_KEY`, `RESEND_API_KEY`, `RESEND_FROM`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`), each commented "Phase N".
  - Make sure `.gitignore` covers `.env*` except `.env.example`, `/playwright-report`, `/test-results` and `supabase/.temp`.
- [ ] **Step 8:** Run `npm run lint && npm run typecheck && npm run build`; all must exit 0.
- [ ] **Step 9:** Commit: `chore: scaffold Next.js app with Tailwind, shadcn/ui and Vitest`.

### Task 2: Local Supabase and foundation schema with RLS

**Files:**
- Create: `supabase/config.toml` (via `supabase init`), `supabase/migrations/20261130000100_foundation.sql`, `supabase/seed.sql`, `supabase/tests/000_helpers.sql`, `supabase/tests/001_rls.sql`, `supabase/tests/002_rate_limit.sql`

**Interfaces — produces (schema `public` unless noted):**
- Enums: `user_role ('admin','employee')`, `account_status ('invited','onboarding','active','suspended','archived')`.
- `org_settings`
  - Singleton: `id boolean primary key default true check (id)`.
  - Organisation and company details: `org_name text not null default 'KidneyMate'`, `legal_name text`, `abn text`, `company_address text`, `company_email text`, `company_phone text`, `website text`.
  - Signatory and branding: `signatory_name text`, `signatory_title text`, `brand_accent text not null default '#0F6E7A' check (brand_accent ~ '^#[0-9A-Fa-f]{6}$')`, `logo_path text`.
  - Rules: `reporting_tz text not null default 'Asia/Dhaka' check (reporting_tz in ('Asia/Dhaka','Australia/Melbourne'))`, `attendance_rules jsonb not null default '{}'` (filled in Phase 3).
  - Tracking: `updated_at timestamptz`, `updated_by uuid`.
- `departments (id uuid pk default gen_random_uuid(), name text not null, archived_at timestamptz, created_at, updated_at)`, with a unique index on `lower(name)`.
- `app_users (id uuid pk references auth.users(id) on delete restrict, role user_role not null, username text not null, full_name text not null, status account_status not null default 'invited', display_tz text not null default 'Asia/Dhaka' check (same two zones), self_password_changes_used int not null default 0, discord_user_id text unique, discord_linked_at timestamptz, created_at, updated_at)`, with a unique index on `lower(username)`.
- `employees (id uuid pk references app_users(id) on delete restrict, employee_code text not null unique, job_title text not null, department_id uuid not null references departments(id), start_date date not null, created_at, updated_at)`.
  - Phase 2 adds the remaining HR columns.
- `audit_log (id bigint generated always as identity pk, actor_id uuid, action text not null, entity_type text not null, entity_id text, changes jsonb not null default '{}', created_at timestamptz not null default now())`, with an index on `(entity_type, entity_id)`.
- `rate_limits (key text, window_start timestamptz, count int not null, primary key (key, window_start))`.
- Functions, all `security definer set search_path = ''`:
  - `public.current_app_user_status() returns account_status`
  - `public.is_active_user() returns boolean`: the caller's status is `onboarding` or `active`.
  - `public.is_admin() returns boolean`: role `admin`, status `active`, and `(auth.jwt()->>'aal') = 'aal2'`.
  - `public.auth_email_for_username(p_username text) returns table (user_id uuid, email text, role user_role, status account_status)`
    - Case-insensitive and trimmed. Execute is granted **only** to `service_role`.
  - `public.rate_limit_hit(p_key text, p_limit int, p_window_seconds int) returns boolean`
    - Upserts the counter for the current fixed window; returns `true` while `count <= p_limit`. Execute **only** to `service_role`.
  - `public.set_display_tz(p_tz text) returns void`: updates the caller's own row. Execute to `authenticated`.
  - `public.audit_row_change()`: trigger. Inserts `audit_log(actor_id = auth.uid(), action = TG_OP, entity_type = TG_TABLE_NAME, entity_id = id::text, changes = {"old":…, "new":…})` containing only changed keys on UPDATE. Attached AFTER INSERT/UPDATE/DELETE on `org_settings`, `departments`, `app_users`, `employees`.
  - `public.set_updated_at()`: trigger, BEFORE UPDATE on each table with `updated_at`.
- RLS policies:

| table | select | insert/update | delete |
|---|---|---|---|
| org_settings | `is_active_user() or is_admin()` | update: `is_admin()` | none |
| departments | `is_active_user() or is_admin()` | `is_admin()` | none (archive via `archived_at`) |
| app_users | `(id = auth.uid() and is_active_user()) or is_admin()` | `is_admin()` | none |
| employees | `(id = auth.uid() and is_active_user()) or is_admin()` | `is_admin()` | none |
| audit_log | `is_admin()` | none; trigger only | none |
| rate_limits | none | none | none |

- Grants: `revoke all on audit_log, rate_limits from anon, authenticated`. On `audit_log`, grant `select` to authenticated (RLS still applies). `anon` gets nothing on any table.

- [ ] **Step 1: Start Docker.** Check with `docker info`; if it fails, run `open -a Docker` and wait until `docker info` succeeds. Then run `supabase init`.
- [ ] **Step 2: Edit `supabase/config.toml`.**
  - Under `[auth]`: `site_url = "http://staff.localhost:3000"`, `additional_redirect_urls = ["http://admin.localhost:3000/**","http://staff.localhost:3000/**"]`, `jwt_expiry = 600`, `enable_signup = false`.
  - `[auth.email] enable_signup = true` (it enables the email provider; registration is blocked by the top-level flag), `enable_confirmations = false`.
  - `[auth.mfa] max_enrolled_factors = 10`, `[auth.mfa.totp] enroll_enabled = true`, `verify_enabled = true`.
  - Run `supabase start`. If it fails because the CLI is too old (installed 2.23.1, current 3.4.0), stop and ask the user before running `brew upgrade supabase`.
- [ ] **Step 3: Write `supabase/tests/000_helpers.sql`** (pgTAP; runs first). It defines schema `tests` with:
  - `tests.create_user(p_email text, p_role user_role, p_status account_status, p_username text) returns uuid`, which inserts into `auth.users` and `app_users`.
  - `tests.authenticate_as(p_user uuid, p_aal text default 'aal1')`, which does `set local role authenticated` and sets `request.jwt.claims` to `{"sub":…,"role":"authenticated","aal":…}`.
  - `tests.clear_authentication()`.
- [ ] **Step 4: Write `supabase/tests/001_rls.sql`** with `plan(N)` and these assertions:
  - Employee A `select count(*) from employees` → 1 (own row only). Employee A selecting B's `app_users` row → 0 rows.
  - Employee A `update departments set name='x'` → 0 rows affected. Employee A `insert into departments` → `throws_ok` (RLS violation).
  - Employee A `select * from audit_log` → 0 rows. `delete from audit_log` by an admin (aal2) → `throws_ok` (permission denied).
  - Admin with `aal1` `select count(*) from employees` → only rows the select policy grants as non-admin, i.e. 0 for an admin without an employee row. `is_admin()` is false.
  - Admin with `aal2`: `is_admin()` is true and they see all employees.
  - Suspended employee (status `suspended`): `select count(*) from org_settings` → 0, `select count(*) from employees` → 0, and `select count(*) from app_users` → 0. A suspended user sees nothing, not even their own row.
  - `anon` role `select * from org_settings` → permission denied.
  - `update org_settings set brand_accent = 'red;}body{display:none'` as an aal2 admin → `throws_ok '23514'` (check violation).
  - Inserting a department `development` when `Development` exists → `throws_ok '23505'`.
  - Updating a department as an aal2 admin → `audit_log` gains a row with `entity_type = 'departments'`, `actor_id` = the admin, and `changes->'new'->>'name'` = the new name.
  - `select * from auth_email_for_username(' johnsmith ')` as the service role → 1 row with A's email. As `authenticated` → `throws_ok` (permission denied for function).
- [ ] **Step 5: Write `supabase/tests/002_rate_limit.sql`.**
  - Calling `rate_limit_hit('k', 3, 60)` four times returns `t,t,t,f`.
  - A different key returns `t`.
  - As `authenticated` → permission denied.
- [ ] **Step 6:** Run `supabase test db`; expect failures because the tables don't exist yet.
- [ ] **Step 7:** Write the migration with exactly the interfaces above. Enable the extensions `pgcrypto`, `btree_gist` (Phase 3) and `pg_cron` (Phase 3 jobs) in schema `extensions`. Insert the `org_settings` default row and the five departments in the migration, since they're needed in production.
- [ ] **Step 8:** Write `supabase/seed.sql` (local dev only, test values).
  - Users (via `auth.users` + `auth.identities` with `crypt(…, gen_salt('bf'))`):
    - Admin `admin@kidneymate.test`, username `KidneyMateAdmin`, password `DevAdminPassword!1`, status `active`, with a verified TOTP factor in `auth.mfa_factors` using secret `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP`.
    - Employee `john.smith@kidneymate.test`, username `JohnSmith`, password `DevEmployeePassword!1`, active, department Development, code `EMP001`.
    - Employee `jane.doe@kidneymate.test`, username `JaneDoe`, password `DevEmployeePassword!1`, status `suspended`, department UX Design, code `EMP002`.
  - Record these values in the README's "Local test accounts" table rather than in chat.
- [ ] **Step 9:** Run `supabase db reset && supabase test db`; all pass.
- [ ] **Step 10:** Put `supabase status` values into `.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`). Set `NEXT_PUBLIC_ADMIN_ORIGIN=http://admin.localhost:3000` and `NEXT_PUBLIC_STAFF_ORIGIN=http://staff.localhost:3000`.
- [ ] **Step 11:** Commit: `feat(db): foundation schema, RLS helpers, audit trigger and rate limiter`.

### Task 3: Pure helpers — usernames and time zones

**Files:**
- Create: `lib/auth/username.ts`, `lib/time/zones.ts`, `tests/unit/username.test.ts`, `tests/unit/zones.test.ts`

**Interfaces — produces:**
- `generateUsername(fullName: string, taken: ReadonlySet<string>): string`. `taken` holds lower-cased usernames.
- `SUPPORTED_TIMEZONES: readonly [{ id: 'Asia/Dhaka', label: 'Bangladesh (Dhaka)' }, { id: 'Australia/Melbourne', label: 'Melbourne' }]`
- `type SupportedTimeZone = 'Asia/Dhaka' | 'Australia/Melbourne'`
- `isSupportedTimeZone(v: unknown): v is SupportedTimeZone`
- `formatInZone(instant: Date, tz: SupportedTimeZone, pattern: string): string` (uses `@date-fns/tz` `TZDate` + date-fns `format`). Install `date-fns@4 @date-fns/tz@1`.

- [ ] **Step 1: Write the failing tests.**
  - `generateUsername('John Smith', new Set())` → `'JohnSmith'`
  - `generateUsername('  john   smith ', new Set())` → `'johnsmith'`. Case is preserved as typed; only whitespace is removed.
  - `generateUsername('John Smith', new Set(['johnsmith']))` → `'JohnSmith2'`
  - `generateUsername('John Smith', new Set(['johnsmith','johnsmith2']))` → `'JohnSmith3'`
  - `generateUsername('Zoë O\'Brien-Ali', new Set())` → `'ZoeOBrienAli'`. Diacritics are stripped (NFKD), and non-alphanumerics are removed.
  - `generateUsername('   ', new Set())` throws `Error('Full name must contain letters or digits')`.
  - `isSupportedTimeZone('Asia/Dhaka')` → true; `isSupportedTimeZone('UTC')` → false.
  - `formatInZone(new Date('2026-10-03T23:30:00Z'), 'Australia/Melbourne', 'yyyy-MM-dd HH:mm')` → `'2026-10-04 10:30'` (after the DST start on 4 Oct 2026, UTC+11).
  - `formatInZone(new Date('2026-04-04T14:30:00Z'), 'Australia/Melbourne', 'yyyy-MM-dd HH:mm')` → `'2026-04-05 01:30'` (before DST ends at 03:00, UTC+11).
  - `formatInZone(new Date('2026-11-30T03:00:00Z'), 'Asia/Dhaka', 'HH:mm')` → `'09:00'`.
- [ ] **Step 2:** Run `npm test`; the new tests fail.
- [ ] **Step 3:** Implement both modules.
- [ ] **Step 4:** Run `npm test`; all pass.
- [ ] **Step 5:** Commit: `feat: username generation and supported time-zone helpers`.

### Task 4: Supabase clients, portal routing proxy and admin idle timeout

**Files:**
- Create: `lib/portal.ts`, `lib/supabase/browser.ts`, `lib/supabase/server.ts`, `lib/supabase/admin.ts`, `proxy.ts`, `app/admin/not-found.tsx`, `app/staff/not-found.tsx`, `tests/unit/portal.test.ts`

**Interfaces — produces:**
- `type Portal = 'admin' | 'staff'`
- `resolvePortal(host: string | null): Portal`: `'admin'` iff the hostname (port stripped, lower-cased) starts with `admin.`.
- `rewritePath(portal: Portal, pathname: string): { kind: 'rewrite'; path: string } | { kind: 'not_found' }`
  - A pathname starting with `/admin` or `/staff` (exact segment) → `not_found`.
  - Otherwise `/${portal}${pathname === '/' ? '' : pathname}`.
  - `/_next`, `/favicon.ico` and `/api` are excluded by the proxy matcher, not here.
- `isAdminSessionExpired(lastSeenMs: number | null, nowMs: number): boolean`: true iff `lastSeenMs !== null && nowMs - lastSeenMs > 12 * 60 * 60 * 1000`.
- `ADMIN_ACTIVITY_COOKIE = 'km_admin_seen'`
- `createBrowserSupabase()`: `createBrowserClient` with the public env.
- `createServerSupabase(): Promise<SupabaseClient>`: `createServerClient` using `cookies()` from `next/headers`, with `cookieOptions` `{ maxAge: 2592000, sameSite: 'lax', secure: production, httpOnly: true, path: '/' }` and **no domain**.
- `createAdminSupabase(): SupabaseClient`: service role, `auth: { persistSession: false, autoRefreshToken: false }`, `import 'server-only'`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/portal.test.ts`.
  - `resolvePortal('admin.localhost:3000')` → `'admin'`
  - `resolvePortal('ADMIN.kidneymate.com.au')` → `'admin'`
  - `resolvePortal('staff.kidneymate.com.au')` → `'staff'`
  - `resolvePortal('kidneymate-hr.netlify.app')` → `'staff'`
  - `resolvePortal(null)` → `'staff'`
  - `rewritePath('admin','/')` → `{kind:'rewrite', path:'/admin'}`
  - `rewritePath('staff','/profile')` → `{kind:'rewrite', path:'/staff/profile'}`
  - `rewritePath('staff','/admin/settings')` → `{kind:'not_found'}`
  - `rewritePath('admin','/staff')` → `{kind:'not_found'}`
  - `rewritePath('admin','/administrator')` → `{kind:'rewrite', path:'/admin/administrator'}`
  - `isAdminSessionExpired(null, 0)` → false
  - `isAdminSessionExpired(0, 12*3600*1000)` → false
  - `isAdminSessionExpired(0, 12*3600*1000 + 1)` → true
- [ ] **Step 2:** Run `npm test`; the portal tests fail.
- [ ] **Step 3:** Implement `lib/portal.ts` and the three clients.
- [ ] **Step 4: Implement `proxy.ts`** (`export async function proxy(request)`).
  - Matcher: everything except `/_next/static`, `/_next/image`, `favicon.ico`, `/api/`.
  - Order of work:
    1. Resolve the portal and the rewrite; `not_found` → rewrite to `/${portal}/__not_found` (a missing route, so the portal's not-found renders with 404).
    2. Create a server client bound to request/response cookies and call `supabase.auth.getUser()` to refresh the session.
    3. **Admin portal with a user:** if the `km_admin_seen` cookie is expired → `signOut({ scope: 'local' })` and redirect to `/login?reason=timeout`. Otherwise set `km_admin_seen = Date.now()` (httpOnly, sameSite lax, no domain).
    4. Unauthenticated requests to anything except `/login` (and `/mfa` on admin) → redirect to `/login`.
  - Role and AAL checks are **not** done here; the layouts do them (Task 6).
- [ ] **Step 5:** Run `npm test` (all pass) and `npm run build` (exit 0).
- [ ] **Step 6:** Commit: `feat: host-based portal routing, Supabase clients and admin idle timeout`.

### Task 5: Sign-in, sign-out and rate limiting (server)

**Files:**
- Create: `lib/rate-limit.ts`, `lib/auth/actions.ts`, `lib/auth/guards.ts`, `tests/integration/auth-actions.test.ts`

**Interfaces:**
- Consumes: `createServerSupabase`, `createAdminSupabase` (Task 4); DB functions `auth_email_for_username`, `rate_limit_hit` (Task 2).
- Produces:
  - `checkRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean>`
  - `type ActionResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> }`
  - `resolveStaffLogin(username: string): Promise<{ email: string } | null>`: null unless the role is `employee` and the status is `onboarding|active`. Exported for testing.
  - `signInStaff(prev: ActionResult | null, form: FormData): Promise<ActionResult>`, which redirects to `/` on success.
  - `signInAdmin(prev: ActionResult | null, form: FormData): Promise<ActionResult>`, which redirects to `/mfa` on success.
  - `signOut(): Promise<void>`, which redirects to `/login`.
  - `type CurrentAppUser = { id: string; role: 'admin'|'employee'; username: string; fullName: string; status: AccountStatus; displayTz: SupportedTimeZone; email: string }`
  - `getCurrentAppUser(): Promise<CurrentAppUser | null>`
  - `requireAdmin(): Promise<CurrentAppUser>`
    - No user → redirect `/login`.
    - Role ≠ admin or status ≠ active → sign out, redirect `/login?reason=forbidden`.
    - `aal` ≠ `aal2` (`supabase.auth.mfa.getAuthenticatorAssuranceLevel()`) → redirect `/mfa`.
  - `requireEmployee(): Promise<CurrentAppUser>`
    - No user → redirect `/login`.
    - Role ≠ employee or status not `onboarding|active` → sign out, redirect `/login?reason=forbidden`.
- Copy (exact):
  - Any credential failure: `"Incorrect username or password."` (staff) and `"Incorrect email or password."` (admin).
  - Limit hit: `"Too many attempts. Please wait a few minutes and try again."`
- Limits: per-identifier `signin:staff:<lower(username)>` / `signin:admin:<lower(email)>` 5 per 900 s; per-IP `signin:ip:<x-forwarded-for first entry>` 30 per 900 s.

- [ ] **Step 1: Write the failing tests** (`tests/integration/auth-actions.test.ts`, against the seeded local Supabase).
  - `resolveStaffLogin('JohnSmith')` → `{ email: 'john.smith@kidneymate.test' }`
  - `resolveStaffLogin('  johnsmith ')` → the same
  - `resolveStaffLogin('JaneDoe')` → `null` (suspended)
  - `resolveStaffLogin('KidneyMateAdmin')` → `null` (admin)
  - `resolveStaffLogin('Nobody')` → `null`
  - `checkRateLimit('test:<random>', 2, 60)` three times → `[true, true, false]`
- [ ] **Step 2:** Run `npm run test:integration`; it fails.
- [ ] **Step 3:** Implement `lib/rate-limit.ts` and `lib/auth/actions.ts` (zod-validate the form: username 1–64 chars, email valid, password 1–256 chars) and `lib/auth/guards.ts`. `signInAdmin` must check the role/status after sign-in and `signOut` with the generic error if it isn't an active admin.
- [ ] **Step 4:** Run `npm run test:integration`; all pass.
- [ ] **Step 5:** Commit: `feat(auth): username sign-in, admin sign-in, guards and rate limiting`.

### Task 6: Design system, portal shells and auth pages

**Files:**
- Create/modify: `app/globals.css` (tokens), `app/layout.tsx`, `components/shell/nav-config.ts`, `components/shell/admin-shell.tsx`, `components/shell/staff-shell.tsx`, `components/shell/user-menu.tsx`, `components/shell/timezone-select.tsx`, `components/shell/live-clock.tsx`, `app/admin/(auth)/login/page.tsx`, `app/admin/(auth)/mfa/page.tsx`, `components/auth/mfa-panel.tsx`, `app/staff/(auth)/login/page.tsx`, `components/auth/login-form.tsx`, `app/admin/(app)/layout.tsx`, `app/staff/(app)/layout.tsx`

**Interfaces:**
- Consumes: `requireAdmin`, `requireEmployee`, `signInStaff`, `signInAdmin`, `signOut` (Task 5); `SUPPORTED_TIMEZONES`, `formatInZone` (Task 3); `createBrowserSupabase` (Task 4); `setDisplayTimeZone` (Task 7). Until Task 7 lands, the selector renders the zone read-only.
- Produces:
  - `type NavItem = { href: string; label: string; icon: LucideIcon }`
  - `ADMIN_NAV: NavItem[]` = `[{'/', 'Overview'}, {'/settings', 'Settings'}]`
  - `STAFF_NAV: NavItem[]` = `[{'/', 'Home'}, {'/profile', 'Profile'}]`
  - Later phases append, in the `R§21` order.
- Design tokens in `globals.css`:
  - Neutral greys, `--brand` (from `org_settings.brand_accent`, injected by the root layout as `style={{'--brand': accent}}` after validating with `/^#[0-9A-Fa-f]{6}$/`, fallback `#0F6E7A`). `--primary` maps to `--brand`.
  - `--radius: 0.375rem`, base font size 14px for app chrome, Geist Sans/Mono via `next/font`.
  - Light and dark via `prefers-color-scheme`.
- Layout rules:
  - **Admin:** shadcn `Sidebar`, collapsible to icons on desktop and a `Sheet` drawer below `md`. The header has the org name, `LiveClock` (in the user's display zone, with the zone label shown), `TimezoneSelect` and `UserMenu` (name, email, Sign out).
  - **Staff:** a sidebar on `md+`; below `md`, a fixed bottom tab bar holding `STAFF_NAV` with 44 px min targets, plus a header with the org name and `UserMenu`.
  - Every page title is an `h1`; no repeated page descriptions.
- **Admin MFA page (client, `mfa-panel.tsx`):**
  - Calls `supabase.auth.mfa.listFactors()`.
  - If there is no verified TOTP factor: `mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator' })`, then show the QR (`totp.qr_code` as an `<img src>`), the secret in monospace, and a 6-digit input.
  - Otherwise: the 6-digit input only.
  - Submit → `mfa.challengeAndVerify({ factorId, code })` → `router.replace('/')` + `router.refresh()`. On error: `"That code didn't work. Check your authenticator app and try again."`
  - The submit button shows a spinner and is disabled while pending.
- **Login pages:**
  - A centred card with the org name as text (no invented logo) and the fields; `useActionState` drives a pending state and inline errors.
  - `?reason=timeout` → notice `"You were signed out after 12 hours of inactivity."`
  - `?reason=forbidden` → `"This account can't sign in here."`

- [ ] **Step 1:** Implement the tokens, root layout, `nav-config`, shells, `LiveClock` (ticks every second from `Date.now()`; display only) and `UserMenu`.
- [ ] **Step 2:** Implement the login pages, `login-form.tsx` (props `variant: 'staff' | 'admin'`, `action`) and the MFA page/panel.
- [ ] **Step 3: Wire the `(app)` layouts.**
  - The admin layout calls `requireAdmin()` and renders `AdminShell`.
  - The staff layout calls `requireEmployee()` and renders `StaffShell`.
  - The admin `(auth)/mfa` page calls `getCurrentAppUser()`: no user → `/login`; already `aal2` → `/`.
- [ ] **Step 4:** Run `npm run typecheck && npm run lint && npm run build`; exit 0.
- [ ] **Step 5:** Manual smoke test with `npm run dev`.
  - `staff.localhost:3000` → sign in as `JohnSmith` → the staff shell renders.
  - `admin.localhost:3000` → sign in as admin → MFA page → enter the TOTP from the seed secret (`npx otpauth`-style one-liner via node) → admin shell.
- [ ] **Step 6:** Commit: `feat(ui): design tokens, admin and staff shells, sign-in and MFA pages`.

### Task 7: Real Phase 1 pages — settings, overview, home, profile, display time zone

**Files:**
- Create: `lib/settings/schema.ts`, `lib/settings/actions.ts`, `app/admin/(app)/page.tsx`, `app/admin/(app)/settings/page.tsx`, `components/settings/organisation-form.tsx`, `components/settings/departments-table.tsx`, `app/staff/(app)/page.tsx`, `app/staff/(app)/profile/page.tsx`, `tests/unit/settings-schema.test.ts`, `tests/integration/settings-actions.test.ts`

**Interfaces:**
- Consumes: `requireAdmin`, `requireEmployee`, `getCurrentAppUser`, `ActionResult` (Task 5); `isSupportedTimeZone` (Task 3).
- Produces:
  - `organisationSchema` (zod)
    - `orgName` 1–120
    - `legalName`, `abn`, `companyAddress`, `companyPhone`, `signatoryName`, `signatoryTitle`: optional ≤ 200
    - `companyEmail`: optional email; `website`: optional URL
    - `brandAccent`: `/^#[0-9A-Fa-f]{6}$/`
    - `reportingTz`: the supported zones
  - `departmentNameSchema`: trimmed, 1–60 chars.
  - `updateOrganisation(prev, form): Promise<ActionResult>`
  - `createDepartment(prev, form): Promise<ActionResult>`: the unique violation `23505` maps to `"A department with that name already exists."`
  - `renameDepartment(id: string, name: string): Promise<ActionResult>`
  - `setDepartmentArchived(id: string, archived: boolean): Promise<ActionResult>`
  - `setDisplayTimeZone(tz: string): Promise<ActionResult>`: calls the `set_display_tz` RPC.
  - All admin actions call `requireAdmin()` first and use the **user's** server client, so RLS applies. Each calls `revalidatePath`.
- **Pages:**
  - **Admin Overview:** an `h1` "Overview" plus a compact "Setup status" list. Each row is a real check with a link:
    - Organisation details (`legal_name` and `signatory_name` set)
    - Departments (≥ 1 active)
    - Integrations: Google Drive / Resend / Discord, each shown as `Awaiting configuration` (Phases 4–5 replace this with live status)
  - **Admin Settings:** tabs `Organisation` and `Departments` only.
    - The departments table has inline rename, an Archive/Restore button (a confirm dialog for archive) and an add row.
    - The archived count is shown with a toggle to show archived departments.
  - **Staff Home:** `h1` "Good morning/afternoon/evening, {first name}" (in the display zone), today's date and `LiveClock`, and a summary of job title, department and employee ID.
  - **Staff Profile:** read-only account details (full name, username, email, employee ID, department, start date), the display time-zone select (calls `setDisplayTimeZone`, toast on confirm) and Sign out.

- [ ] **Step 1: Write the failing unit tests** (`settings-schema.test.ts`).
  - `brandAccent: '#0F6E7A'` parses.
  - `brandAccent: 'red;}body{display:none'`, `'#FFF'` and `'#GGGGGG'` all fail.
  - `reportingTz: 'UTC'` fails.
  - `departmentNameSchema.parse('  Finance  ')` → `'Finance'`; `''` fails.
- [ ] **Step 2: Write the failing integration tests** (`settings-actions.test.ts`). They exercise the DB path directly with an authenticated aal2 admin client created by signing in with the seed admin, verifying the TOTP with `otpauth`, and using the session.
  - An admin client updating `org_settings.brand_accent` to `'#112233'` → persisted.
  - The `JohnSmith` client (aal1 employee) updating `org_settings` → 0 rows changed, and the value is unchanged.
  - `JohnSmith` calling `rpc('set_display_tz', { p_tz: 'Australia/Melbourne' })` → own row updated.
  - `rpc('set_display_tz', { p_tz: 'UTC' })` → error.
- [ ] **Step 3:** Run `npm test && npm run test:integration`; the new tests fail.
- [ ] **Step 4:** Implement the schema, actions and pages. Wire `TimezoneSelect` to `setDisplayTimeZone`. Disable it while saving; toast `"Time zone updated"` only after `{ ok: true }`.
- [ ] **Step 5:** Run `npm test && npm run test:integration && npm run build`; all pass.
- [ ] **Step 6:** Commit: `feat: organisation and department settings, overview setup status, staff home and profile`.

### Task 8: Admin bootstrap CLI

**Files:**
- Create: `lib/admin/bootstrap.ts`, `scripts/create-admin.ts`, `tests/integration/bootstrap.test.ts`

**Interfaces:**
- Consumes: `createAdminSupabase` (Task 4 — the script constructs its own service client from env because `server-only` can't load in tsx; factor the client config into `lib/supabase/admin-config.ts` without `server-only` and import it in both), `generateUsername` (Task 3).
- Produces:
  - `createAdminAccount(client: SupabaseClient, input: { email: string; fullName: string; password: string }): Promise<{ userId: string; username: string }>`
    1. Validates: email; full name 2–120; password ≥ 14 chars and not containing the lower-cased name-without-spaces.
    2. Creates the auth user with `email_confirm: true`.
    3. Inserts `app_users` with role `admin` and status `active`.
    4. If the `app_users` insert fails, deletes the auth user again.
- The script prompts for the email, full name and password (hidden input, entered twice). It prints the username and `"Sign in at <NEXT_PUBLIC_ADMIN_ORIGIN>/login and set up your authenticator app."` It never prints the password.

- [ ] **Step 1: Write the failing tests.**
  - Creating `{ email: 'second.admin+<rand>@kidneymate.test', fullName: 'Second Admin', password: 'Correct-Horse-Battery-9' }` → returns a username starting with `SecondAdmin`, and the `app_users` row has role `admin`, status `active`.
  - A password of `'short'` → rejects with `/at least 14 characters/`.
  - Password `'SecondAdminPassword1'` for full name `Second Admin` → rejects with `/must not contain your name/`.
  - Afterwards the test deletes the user it created.
- [ ] **Step 2:** Run `npm run test:integration`; it fails.
- [ ] **Step 3:** Implement the function and the script.
- [ ] **Step 4:** Run the tests; they pass.
- [ ] **Step 5:** Commit: `feat: admin bootstrap CLI`.

### Task 9: End-to-end tests, docs and checklist

**Files:**
- Create: `playwright.config.ts`, `e2e/helpers.ts`, `e2e/staff-auth.spec.ts`, `e2e/admin-auth.spec.ts`, `e2e/portal-isolation.spec.ts`, `README.md`, `docs/checklist.md`

**Interfaces:**
- Consumes: the seeded accounts (Task 2), the pages (Tasks 6–7).
- `playwright.config.ts`: `webServer: npm run build && npm run start` on port 3000; projects `chromium` desktop and `mobile` (Pixel 7). `baseURL`s come from the env origins.
- `e2e/helpers.ts`: `totpFor(secret: string): string` (otpauth), `signInStaff(page, username, password)`, `signInAdmin(page)` (email, password, then TOTP).

- [ ] **Step 1: Write `staff-auth.spec.ts`.**
  - Sign in with `johnsmith` (lower case) → the Home heading contains `John`.
  - A new page in the same context, opening `/profile` → still signed in (persistence).
  - An auth cookie exists with an `expires` ≥ 29 days from now and no `domain` beginning with `.`.
  - Wrong password → `"Incorrect username or password."`
  - `JaneDoe` (suspended) → the same generic error.
  - Six wrong attempts for `JohnSmith` → `"Too many attempts…"`. Use a unique IP header or reset `rate_limits` in `beforeEach` via the service client.
- [ ] **Step 2: Write `admin-auth.spec.ts`.**
  - Admin password sign-in lands on `/mfa`.
  - Visiting `/settings` before entering the code redirects to `/mfa`.
  - Entering the TOTP → Overview `h1` visible.
  - Settings: change the org name → after the toast, reload → the value persists.
  - Add department `Finance` → it appears in the list.
  - Add `finance` → `"A department with that name already exists."`
  - A factor-less admin created in `beforeAll` via `createAdminAccount` → sign-in → `/mfa` shows a QR image.
  - Idle timeout: set the cookie `km_admin_seen` to `Date.now() - 13h` → navigating to `/` redirects to `/login?reason=timeout` with the timeout notice.
- [ ] **Step 3: Write `portal-isolation.spec.ts`.**
  - `staff.localhost:3000/admin/settings` → HTTP 404.
  - `admin.localhost:3000/staff` → 404.
  - After signing in as `JohnSmith` on the staff host, `admin.localhost:3000/` → the admin login page (no shared cookie).
  - Submitting `john.smith@kidneymate.test` / the employee password on the admin login → `"Incorrect email or password."`
  - The seed admin's email as a username on the staff login → `"Incorrect username or password."`
- [ ] **Step 4:** Run `npx playwright install chromium && npm run test:e2e`; all pass on both projects. Fix any failures in the owning task's code; don't weaken the tests.
- [ ] **Step 5: Write `README.md`.**
  - Prerequisites (Node 24, Docker, Supabase CLI) and local setup (`supabase start`, `.env.local` from `supabase status`, `npm run dev`, open `admin.localhost:3000` / `staff.localhost:3000`).
  - Scripts, the local test accounts table, and the `admin:create` usage.
  - Links to the design and requirements.
- [ ] **Step 6: Write `docs/checklist.md`.**
  - Phases 1–5 with their items from `R§25`. Phase 1 items are ticked with their test file names. Integrations are marked "awaiting configuration".
- [ ] **Step 7:** Final verification: `npm run lint && npm run typecheck && npm test && npm run test:integration && supabase test db && npm run test:e2e`; all exit 0. Paste a summary of the counts into `docs/checklist.md` under "Phase 1 test results".
- [ ] **Step 8:** Commit: `test: Phase 1 end-to-end coverage, README and checklist`.

# Phase 5 — Contractor Management, Compliance & Finance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Manage overseas contractors end to end. That covers profiles and banking details, agreements, compliance/IP/access registers, effective-dated service fees, monthly service statements, contractor-confirmed Service Invoices, recorded external payments with confirmations, finance reports with CSV export, retention flags, and Drive archiving to restricted folders.

**Architecture:**
- **Postgres owns the money.** Fee calculation is one SQL function, `service_statement()`, over `numeric`. Invoices freeze a jsonb snapshot of its output plus entity and contractor snapshots. A trigger forbids edits after submission.
- **Reuse, don't duplicate:**
  - Agreements generalise Phase 2's offer-letter pipeline (template → draft → PDF version → respond).
  - PDFs reuse `@react-pdf/renderer` and the branding from `lib/offers/pdf.tsx`.
  - Files reuse `employee_documents` versions and `/api/documents/[versionId]`.
  - Drive reuses `drive_sync_jobs` and `resolveFolder`.
  - Notifications reuse `notify()` and the outbox.
- **Contractor wording comes from `terms()`.** Table names stay as they are.

**Tech Stack:** Existing stack only. No new dependencies.

**Spec:**
- Requirements: `docs/requirements-contractor-finance.md` (`C§n`).
- Design: `docs/superpowers/specs/2026-12-01-phases-3-5-design.md` § Phase 5 and § Cross-cutting decisions.

## Global Constraints

### Carried over from Phases 1–4
- RLS on every table, explicit grants only, and audit triggers on every new table.
- `SECURITY DEFINER` functions use `search_path=''`, and `is_admin()` (aal2) gates admin functions.
- Local ports are 553xx. Migrations are applied with `psql -v ON_ERROR_STOP=1 -f` plus a row inserted into `supabase_migrations.schema_migrations`. pgTAP runs via psql.
- Run e2e on port 3200 with the origin env overrides, because the user's dev server holds 3000.
- Every commit ends with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Name migrations `202612060001NN_phase5_<topic>.sql` and pgTAP files `supabase/tests/014_…` onward.
- **Non-destructive migrations only:**
  - no column drops;
  - existing rows keep their meaning;
  - never reclassify existing employees.

### Money
- Amounts are `numeric(14,2)`; rates and hours are `numeric(12,4)`. Currency is ISO `char(3)`.
- Rounding is half-up to 2 decimals, done once per line amount. Never round an intermediate rate.
- No JS arithmetic on money. The UI formats strings it gets from SQL.

### Fixtures pinned by `C§10`
| Terms | Approved hours | Expected |
|---|---|---|
| BDT 25,000/month, 160 h target, proportional | — | hourly equivalent 156.25 |
| same | 160 | 25,000.00 |
| same | 150 | 23,437.50 |
| same | 120 | 18,750.00 |
| fixed monthly fee | 120 | 25,000.00 |

### Exact enums
- **Invoice status:**
  `draft`, `submitted`, `under_review`, `changes_requested`, `approved_for_payment`, `partially_paid`, `paid`, `cancelled`.
- **Compliance status:**
  `pending`, `completed`, `requires_review`, `not_applicable`, `expired`.
- **Agreement types:**
  `offer_letter`, `independent_contractor_agreement`, `statement_of_work`, `ip_assignment`, `nda`, `information_security_agreement`, `contractor_information_declaration`, `agreement_variation`, `termination_notice`, `comprehensive_service_agreement`.
- **Payment verification:** `recorded`, then `verified`, then `acknowledged`, or `disputed` (the contractor reports a discrepancy).

### Never
- Never invent ABN, ACN, TIN or other identifiers. Blank stays blank.
- Never auto-apply GST, PAYG or super.
- Never title a document "Tax Invoice". Use "Service Invoice".
- Never call acceptance an electronic signature. Use the exact copy: *"Accepting records your acknowledgement in KidneyMate. It is not a certified electronic signature."*
- Never put financial, banking or compliance content in Discord, in notification titles, or in team-shared Drive folders.
- Never store banking details in Drive or in plaintext. Never include them in `audit_log.changes`.

### Isolation
- A contractor reads only their own rows and files. Admins read everything.
- Contractors can never write approved hours, fee terms, invoice amounts or payment rows.

### Navigation (final)
- **Admin:** Overview, People, Attendance, Availability, Approvals, Work Updates, Tasks, Finance, Requests, Reports, Settings.
- **Staff:** Home, Attendance, Availability, Tasks, Work Updates, Payments (contractors only), Agreements, Requests, Profile.

### Billing periods
- Billing periods are **calendar months only** (the `C§5` default).
- Configurable:
  - the request opening day (`invoice_request_opens_days_before`);
  - payment due terms (`payment_terms_days`).
- `shortcut:` custom period lengths (fortnightly and so on) are deferred until a contract needs them. `service_statement` already takes any date range.

### Order and parallelism
- T1 comes first.
- Then two tracks on separate branches, the same way Phases 3 and 4 were built:
  - **A:** T2 → T3.
  - **B:** T4 → T5.
- Merge both tracks, then do T6 → T7 → T8 → T9 in order.

## Review Focus

1. **Double-clicking "Submit invoice"** or retrying it must create one invoice with one number. Mechanisms: an idempotency key plus the uniqueness constraint. Tests: pgTAP in T6, integration in T6.
2. **A rate change or entity edit after submission** must leave the submitted invoice, its lines, its PDF and its snapshot byte-identical. Test: pgTAP in T6 (change the terms and `org_settings`, then compare the snapshot).
3. **Overpayment, a currency mismatch, or recording a payment against an unapproved invoice** must be refused. A partial payment must leave `partially_paid` with the correct outstanding balance. Test: pgTAP in T7.
4. **Contractor B opening contractor A's invoice PDF, payment confirmation or statement by id** (via `/api/documents/[id]`, the RPCs or table reads) must be denied. Test: pgTAP in T6/T7 and integration in T7.
5. **Billing periods are calendar months of `work_date` values** (dates already in the reporting time zone), never UTC timestamps. A shift that crosses midnight counts on its `work_date`. Test: pgTAP in T3, with a 23:00–02:00 shift on the last day of the month.

---

### Task 1: Contractor profile, banking details, legal entity settings, terminology

**Files:**
- Migration `20261206000100_phase5_profiles.sql`.
- `lib/employees/{schema.ts,details-service.ts,queries.ts}`: new fields.
- `lib/finance/bank-details.ts` (new).
- `lib/settings/*` and `components/settings/legal-entity-form.tsx`: a new Settings tab, **Legal entity & billing**.
- `components/employees/{contractor-details.tsx,bank-details-panel.tsx}`.
- `components/shell/nav-config.ts` and both shells.
- `lib/requests/schema.ts`.
- Tests: `supabase/tests/014_phase5_profiles.sql`, `tests/unit/bank-details.test.ts`, `tests/unit/nav-config.test.ts`.

**Produces:**
- **`employees` columns** (all nullable):
  - `legal_name`;
  - `tax_residency char(2)`;
  - `business_status` enum `individual|registered_business`;
  - `business_name`;
  - `tax_identifiers jsonb not null default '{}'`, an object of label → value, entered by the admin and never generated;
  - `service_title`, `service_scope`, `agreement_reference`;
  - `preferred_payment_method` enum `bank_transfer|wise|other`.
- **Reused columns:** contractor ID = `employee_code`, commencement = `start_date`, expiry = `end_date`.
- **`bank_details`** `(employee_id pk, ciphertext, last4, approved_by, approved_at)`.
- **`bank_detail_changes`** `(id, employee_id, ciphertext, last4, status pending|approved|rejected, requested_by, decided_by, decided_at, decision_note)`, with a partial unique index allowing one `pending` row per employee.
- **Bank-detail grants and audit:**
  - No grants to `authenticated` on either ciphertext table. Both are reached through a `security definer` view or function that returns `last4`, status and dates only:
    - `my_bank_details()`, for the caller;
    - `bank_details_masked(p_employee)`, for admins.
  - Audit triggers strip `ciphertext`, the same way `integration_credentials` is handled today.
- **`decide_bank_change(p_id uuid, p_approve bool, p_note text)`**: admin only (aal2). On approve it upserts into `bank_details` in the same transaction.
- **`lib/finance/bank-details.ts`:**
  - `BankDetails` is `{ holderName, bankName, branch, accountNumber, swiftBic, routing }` (zod; account number is 4–34 alphanumerics).
  - `sealBankDetails(d): { ciphertext, last4 }` uses `seal(JSON, "bank-details")`.
  - `openBankDetails(ciphertext): BankDetails`.
  - Server actions:
    - `requestBankChange` (self, contractor only): it inserts with the service client after checking the session.
    - `decideBankChange` (admin).
    - `revealBankDetails(employeeId)` (admin, aal2): it writes an `audit_log` row `bank_details.reveal` with no values in it.
- **`org_settings` columns:**
  - `acn`;
  - `gst_status` enum `unknown|registered|not_registered`, default `unknown`;
  - `registered_country char(2)`, `billing_email`;
  - `reporting_currency char(3) default 'AUD'`;
  - `default_payment_terms_days int default 14 check (0..120)`;
  - `invoice_number_pattern text default 'KM-{contractorCode}-{YYYY}-{MM}-{seq:3}'`;
  - `invoice_request_opens_days_before int default 0 check (0..10)`.
- **Reused `org_settings` columns:**
  - `org_name` is the trading name (seeded as KidneyMate);
  - `legal_name`, `abn`, `company_address` (the registered address), `signatory_name` and `signatory_title`.
- **`entity_issue_blockers(): text[]`** is a SQL function that returns the labels of required blank fields. Required: legal name, registered address, registered country, signatory name. ABN and ACN are never required.
- **Navigation:**
  - `nav-config.ts` adds `contractorOnly?: boolean` to `NavItem`. `StaffShell` filters on the session's `engagement_type`.
  - Admin nav adds Finance (`/finance`) and Reports (`/reports`).
  - Staff nav adds Payments (`/payments`, `contractorOnly`) and Agreements (`/agreements`).
  - All of these are in the final order from Global Constraints. Pages that don't exist yet render a "Coming soon" `NotFoundView` until their task lands.
- **Requests:** `request_type` gains `payment`, labelled `terms(t).paymentRequest`.
- **`lib/terms.ts`** adds `paymentRequest` ("Salary request" / "Payment request") and `rate` ("Wage" / "Service rate").

- [ ] Write pgTAP `014`:
  - an employee can't select `bank_details` or `bank_detail_changes`;
  - `my_bank_details()` returns only the caller's `last4`;
  - a second pending change raises `23505`;
  - `decide_bank_change` by a non-admin raises `42501`;
  - approving one copies the ciphertext into `bank_details`;
  - the audit row for both tables has no `ciphertext` key;
  - `entity_issue_blockers()` on the seed returns the 4 labels, and returns `{}` once they are filled.
- [ ] Write unit tests:
  - `sealBankDetails` round-trips and `last4` is correct;
  - an account number with spaces is normalised;
  - `STAFF_NAV` order matches Global Constraints, and Payments is hidden when not a contractor.
- [ ] Run both and see them fail. Write the migration and code. Regenerate `lib/database.types.ts`. Run lint, typecheck, unit, pgTAP and integration.
- [ ] Build the UI:
  - Admin profile **Personal** and **Engagement** tabs show the contractor fields when `engagement_type='contractor'`.
  - A **Banking** panel shows the masked value, pending changes with Approve/Reject, and Reveal.
  - Staff Profile shows "Payment details" (masked value plus a "Request change" dialog, contractors only).
  - Settings gets a **Legal entity & billing** tab showing the blockers list.
- [ ] Commit `feat(p5): contractor profile, banking, legal entity settings`.

### Task 2: Service fee terms and the calculation function (track A)

**Files:**
- Migration `20261206000200_phase5_fees.sql`.
- `lib/finance/{fees.ts,fee-actions.ts}`, `components/finance/service-fee-terms.tsx`.
- Admin profile tab "Service fees" (contractors only).
- Tests: `supabase/tests/015_phase5_fees.sql`.

**Produces:**
- **`service_fee_terms`**:
  - Columns: `id, employee_id, effective_from date, method enum proportional_monthly|fixed_monthly|hourly, monthly_fee, hourly_rate, currency, weekly_target_hours, monthly_target_hours, target_basis enum fixed|calendar|agreed, additional_hours_policy enum standard_rate|separate_rate|included|requires_approval, additional_rate, reimbursements_allowed bool default true, payment_frequency enum monthly default monthly, payment_terms_days, reason text not null (5..500), agreement_id → offer_letters null, created_by, created_at`.
  - `unique (employee_id, effective_from)`.
  - Checks:
    - `proportional_monthly` and `fixed_monthly` require `monthly_fee`;
    - `hourly` requires `hourly_rate`;
    - `separate_rate` requires `additional_rate`;
    - `proportional_monthly` requires `monthly_target_hours > 0`, unless the basis is `calendar`, which requires `weekly_target_hours`.
  - **Insert-only:** no update or delete grants for anyone, and a trigger raises on update.
  - RLS: an admin selects and inserts; the contractor selects their own rows.
- **`service_month_targets (employee_id, month date check (extract(day from month)=1), target_hours, reason, created_by)`**, with primary key `(employee_id, month)`. This holds the explicitly agreed target used when `target_basis='agreed'`. It is insert-only, the same as the terms.
- **`service_statement(p_employee uuid, p_start date, p_end date) returns jsonb`**:
  - `security definer`. It is allowed when `is_admin()` or `auth.uid() = p_employee`; otherwise it raises `42501`.
  - `stable`. Uses whole days: `p_end` is inclusive.
  - **Output shape** (the T6 snapshot freezes it verbatim):
    `{ period:{start,end}, currency, terms:[{id,effective_from,method,…}], target_hours, minutes:{recorded, approved, pending, disputed, breaks}, approved_hours, additional_hours, days:[{work_date,status,net_min,break_min}], exceptions:[{work_date,status}], lines:[{kind:'base'|'additional', term_id, description, hours, rate, amount}], total, warnings:[text] }`.
- **Hours:**
  - Each day comes from `attendance_days` joined to its `current_version_id`.
  - Approved means status `approved`.
  - Pending means `in_progress|pending_review|incomplete`.
  - Disputed means `rejected|correction_requested`.
  - Minutes come from `net_min` and breaks from `break_min`.
  - Days with no row are omitted.
  - Exceptions are every non-approved day in the period.
- **Segments:**
  - Split the period at each `effective_from` inside it.
  - Each segment uses the latest terms with `effective_from <= segment start`.
  - A day before the first terms adds the warning `no_terms` and contributes no amount.
  - Mixed currencies across segments raise `22023` (`currency_change_mid_period`).
- **Target hours:**
  - `fixed`: `monthly_target_hours`.
  - `calendar`: `weekly_target_hours × (count of Mon–Fri dates in the calendar month) / 5`.
  - `agreed`: the `service_month_targets` row. If it is missing, add the warning `target_missing` and produce no lines.
  - The target is for the whole month. A partial period (mid-month start or end) pro-rates the target by days: `target × days_in_period / days_in_month`.
  - **Availability is never read**, so approved availability can't change the target (`C§4`).
- **Lines:**
  - Approved hours are consumed in date order. The first `target_hours` are **base** hours; the rest are **additional**.
  - `proportional_monthly`: base amount is `round(hours × monthly_fee / monthly_target_for_rate, 2)`, where the rate's target is that term's full-month target. This gives 156.25 × 150 = 23,437.50.
  - `fixed_monthly`: one base line per segment, `round(monthly_fee × segment_days / days_in_month, 2)`, regardless of hours. It carries the hours, unrounded, for information.
  - `hourly`: `round(hours × hourly_rate, 2)`.
  - Additional hours depend on the policy:
    - `standard_rate`: the base rate (fee/target for proportional, `hourly_rate` for hourly, fee/target for fixed);
    - `separate_rate`: `additional_rate`;
    - `included`: the line is shown with amount 0;
    - `requires_approval`: the line is shown with amount 0 and the warning `additional_hours_need_approval` (it is settled by a T6 adjustment).
  - `total` is the sum of line amounts.
- **`lib/finance/fees.ts`:**
  - `feeTermsSchema` (zod), plus `createFeeTerms(input)` and `setMonthTarget(input)` admin actions.
  - `formatMoney(amount: string, currency: string)`, which formats a SQL numeric string with `Intl.NumberFormat` **without parsing it to a float**: split on `.` and group the integer part.

- [ ] Write pgTAP `015`. Seed a contractor with terms of BDT 25,000, 160 h target, proportional. Insert approved day versions as fixtures, then assert:
  - **Pinned values:** all five `C§10` values from the table above.
  - **Mid-month rate change:** 25,000 until the 15th, then 30,000 from the 16th. With 80 h before and 80 h after, the lines are 12,500.00 + 15,000.00.
  - **Hourly:** BDT 200/h × 130 h = 26,000.00.
  - **Additional hours:** 170 h on proportional yields 10 additional hours:
    - `standard_rate` = 1,562.50;
    - `separate_rate` at 200 = 2,000.00;
    - `included` = 0 with the line present;
    - `requires_approval` = 0 with the warning.
  - **Pending and disputed:** a `pending_review` day and a `rejected` day show in `minutes.pending`/`minutes.disputed` and `exceptions`, and add no amount.
  - **Calendar basis:** a calendar target for 2026-12 is 40 × 23/5 = 184.
  - **Agreed basis:** with no agreed target, the result has `target_missing` and no lines.
  - **Isolation:** another contractor calling it for this contractor gets `42501`.
  - **Insert-only:** updating `service_fee_terms` raises.
  - **Availability:** an approved availability change for the month leaves `target_hours` unchanged.
  - **Overnight shift** (Review Focus 5): a 23:00–02:00 shift on the last day of the month counts in that month.
- [ ] Write a unit test: `formatMoney("23437.50","BDT")` gives `"BDT 23,437.50"`, and `formatMoney("0.10","AUD")` does not become 0.1000000001.
- [ ] Run and see them fail. Implement. Run and see them pass. Build the UI: the Service fees tab with a history table (newest first, showing what changed against the previous row, the reason and the admin) and a "New terms" dialog.
- [ ] Commit `feat(p5): effective-dated service fees and service_statement()`.

### Task 3: Monthly service statement screens (track A)

**Files:**
- `app/staff/(app)/payments/page.tsx`, with `components/finance/{statement-view.tsx,period-picker.tsx}`.
- `lib/finance/statement.ts`.
- Admin profile tab "Finance", with a statement section.

**Produces:**
- `getStatement(employeeId, month: "YYYY-MM")`, which calls the RPC and adds the period's work updates (titles, dates and status) and the tasks completed in the period. Both are read through RLS.
- `StatementView`, which shows:
  - the billing period, contracted hours and fee, and the rates in effect;
  - minutes by bucket (recorded, approved, pending, disputed, breaks) as hours with 2 decimals;
  - a daily table, plus weekly subtotals by ISO week;
  - the exceptions in their own box;
  - the lines and the estimated total;
  - completed tasks and work updates;
  - amounts:
    - **estimated:** the statement total;
    - **invoiced, approved, paid and outstanding:** these come from T6–T7. Until then they show "—".
- **Staff Payments page:**
  - The current month first: approved hours, estimated fee, and a disabled "Request payment" button labelled with the date it opens (wired up in T6).
  - A month picker for past months.
  - Contractors only. An employee reaching `/payments` gets `notFound()`.

- [ ] Write an integration test (`tests/integration/statement.test.ts`):
  - a contractor sees their own statement and gets an error for another contractor;
  - an approved correction that changes `net_min` changes the estimate on the next call, so the estimate is never cached.
- [ ] Implement and test. Add e2e to `e2e/phase5-finance.spec.ts`: a contractor opens Payments, sees approved hours and the estimated fee, on desktop and Pixel 7.
- [ ] Commit `feat(p5): service statement screens`.

### Task 4: Agreements, by generalising offer letters (track B)

**Files:**
- Migration `20261206000300_phase5_agreements.sql`.
- `lib/offers/*`, kept in place and extended. Don't rename or fork it.
- `app/staff/(app)/agreements/page.tsx`, which replaces offer viewing for everyone.
- Admin profile offers tab, labelled `terms().offerPlural`.
- `supabase/seed.sql`: 9 placeholder templates.
- Tests: `supabase/tests/016_phase5_agreements.sql`, plus extensions to the unit tests in `tests/unit/offer-*.test.ts`.

**Produces:**
- **Enum and columns:**
  - The `agreement_type` enum (exact, from Global Constraints).
  - `offer_letter_templates.agreement_type not null default 'offer_letter'`. The one-default index becomes `unique (agreement_type) where is_default`.
  - `offer_letters` gains:
    - `agreement_type not null default 'offer_letter'`;
    - `title text`;
    - `parent_id uuid → offer_letters` (variations and terminations link to their parent);
    - `signed_document_version_id uuid → employee_document_versions`.
  - `offer_letter_versions` gains `checksum text` (sha256 hex of the issued PDF bytes, not null for new rows) and `entity_snapshot jsonb`.
- `document_type` gains:
  - `signed_agreement`, `invoice`, `service_statement`, `payment_confirmation`, `transfer_receipt`, `compliance_evidence`, `reimbursement_receipt`.
- **Merge fields:** `offerMergeValues` adds:
  - **Contractor:** legal name, business name, tax residency, service title, scope, agreement reference, expiry date.
  - **Fee terms in effect at issue:** method in words, monthly fee, hourly rate, currency, weekly and monthly targets, payment terms in days, additional-hours policy in words.
  - **Entity:** trading name, legal name, ABN and ACN when set, registered address and country, signatory.
  - Unknown fields still render as visible placeholders (existing behaviour).
- **Issue rules:**
  - When `agreement_type <> 'offer_letter'`, `issueOfferWith` refuses while `entity_issue_blockers()` is non-empty: "Complete Legal entity & billing before issuing: …". Preview stays allowed.
  - It stores the checksum and entity snapshot.
  - It emails through the existing outbox path.
- **Acceptance:**
  - `respondToOfferWith` is unchanged for accept and decline.
  - New `uploadSignedCopy(offerId, …)` uses the documents prepare/finalize flow with type `signed_agreement`. It is allowed for the owner or an admin, only while the agreement is `issued` or `accepted`, and sets `signed_document_version_id`.
  - The existing freeze trigger keeps answered versions immutable. Changing an accepted agreement means creating an `agreement_variation` with `parent_id`.
- **Notifications:**
  - When an agreement is issued, the person gets an in-app notification and an email.
  - When it is accepted, declined or a signed copy is uploaded, admins get an in-app notification.
  - Dedupe key: `agreement:<version id>:<event>`.
- **Staff Agreements page:**
  - Every agreement for the person, with status, version, issued and accepted timestamps, a PDF link and a checksum (the first 12 characters, with a copy button).
  - Accept, Decline and Upload signed copy, with the exact non-e-signature copy from Global Constraints.
- **Templates:**
  - Settings → Templates groups templates by agreement type.
  - The seed adds one template per contractor type. Each body starts with `> Template — review with your adviser before use.` and uses merge fields. The comprehensive template combines the IP, confidentiality and security sections.
  - No legal wording is presented as advice.

- [ ] Write pgTAP `016`:
  - an existing offer row defaults to `offer_letter`;
  - two defaults for the same type raise `23505`, while defaults for different types are allowed;
  - after acceptance, updating the version body or checksum raises (existing trigger);
  - `signed_document_version_id` can't be set by another employee;
  - a contractor can't read another contractor's agreement.
- [ ] Write unit tests:
  - the new merge fields render from a profile, fee terms and an org fixture;
  - blank ABN and ACN render nothing (no "ABN:" label with an empty value);
  - `issueOfferWith` refuses contractor types while blockers exist and allows `offer_letter`;
  - the checksum equals the sha256 of the rendered buffer.
- [ ] Implement and test. Extend e2e: an admin issues an Independent Contractor Agreement, the contractor accepts it on mobile, and the version shows the checksum.
- [ ] Commit `feat(p5): agreements on the offer-letter pipeline`.

### Task 5: Compliance checklist, IP contribution and access registers (track B)

**Files:**
- Migration `20261206000400_phase5_registers.sql`.
- `lib/compliance/{queries.ts,actions.ts}`.
- `components/compliance/{checklist.tsx,ip-register.tsx,access-register.tsx}`.
- Admin profile tab "Compliance", which holds all three sections.
- Settings tab "Compliance", holding the organisation assessments.
- Staff Profile: a read-only "Compliance" card.
- Tests: `supabase/tests/017_phase5_registers.sql`.

**Produces:**
- **`compliance_items`:**
  - Columns: `(id, employee_id, item enum, status compliance_status default 'pending', notes, evidence_document_version_id, confirmed_by, reviewed_at, expires_on, unique (employee_id, item))`.
  - Items: `classification_assessment`, `identity`, `tax_residency`, `signed_agreement`, `ip_assignment`, `confidentiality`, `information_security`, `statement_of_work`, `payment_details_verified`, `access_permissions`, `offboarding`.
  - Check: `completed` requires evidence or `confirmed_by`.
  - A nightly sweep (added to `/api/cron/tick`, once per day by date check) sets `expired` where `expires_on < today`.
  - Rows are created lazily: the page shows all 11 items and upserts on first change.
  - An admin can choose **"Ask contractor"** on an item. It sets the item to `requires_review` and notifies the contractor in-app and by email. The notification title names only the item, never any details. The contractor answers by uploading evidence from their Profile → Compliance card.
- **`org_compliance_assessments`:**
  - Columns: `(topic enum primary key, status, notes, evidence_document_version_id, reviewed_by, reviewed_at)`.
  - Topics: `contractor_classification`, `au_employment_obligations`, `bd_employment_obligations`, `payg_withholding`, `superannuation`, `gst`, `tpar`, `overseas_taxation`, `international_payments`, `cross_border_privacy`.
  - Admin only. The UI shows the banner "Tracking only — KidneyMate does not determine legal compliance."
- **`ip_contributions`:**
  - Columns: `(id, employee_id, contributed_on, project, component, description (5..2000), references text[] (≤10, each an https URL), pre_existing_ip text, third_party_materials text, task_id → tasks null, work_update_id → work_updates null, agreement_id → offer_letters null, reviewed_by, reviewed_at, review_note, created_by, created_at)`.
  - A contractor inserts and updates their own unreviewed rows. An admin can do everything, and reviewing locks the row.
  - "Add to IP register" on a work update pre-fills the date, description and task links from that update, so nothing is entered twice.
- **`access_grants`:**
  - Columns: `(id, employee_id, system enum github|figma|discord|google_drive|dev_infrastructure|staging_infrastructure|other, system_label, permission_level text, production_patient_data bool not null default false, justification text, granted_by, granted_on, revoked_by, revoked_on, notes)`.
  - Check: `production_patient_data` requires a `justification` of at least 20 characters.
  - The UI shows a warning that offshore access to identifiable production patient data is restricted by default.
  - Admin writes only. The contractor reads their own rows.
- Every compliance write is audited by the standard trigger. The admin who confirms an item is recorded in `confirmed_by`.

- [ ] Write pgTAP `017`:
  - `completed` without evidence or a confirmer raises `23514`;
  - a contractor can't update a reviewed IP row or another contractor's row;
  - a contractor can't insert into `access_grants`;
  - `production_patient_data` without a justification raises;
  - an employee can't read `org_compliance_assessments`.
- [ ] Implement. The evidence upload reuses the documents flow with type `compliance_evidence`.
- [ ] Commit `feat(p5): compliance, IP and access registers`.

### Merge point
- Merge track A and track B into the Phase 5 branch.
- Regenerate the types, then run the full suites.
- Fix any nav and profile-tab conflicts by keeping both sides.

### Task 6: Request Payment, invoices and admin review

**Files:**
- Migration `20261206000500_phase5_invoices.sql`.
- `lib/finance/{invoices.ts,invoice-actions.ts,invoice-pdf.tsx,statement-pdf.tsx}`.
- `app/staff/(app)/payments/request/page.tsx`.
- `app/admin/(app)/finance/{page.tsx,invoices/[id]/page.tsx}`.
- `components/finance/{invoice-preview.tsx,invoice-register.tsx,invoice-actions.tsx}`.
- Tests: `supabase/tests/018_phase5_invoices.sql`, `tests/integration/invoices.test.ts`, `tests/unit/invoice-number.test.ts`.

**Produces:**
- **`invoices`:**
  - Columns: `(id, employee_id, kind enum standard|supplementary, source enum generated|external, period_start, period_end, number text unique, status invoice_status, currency, total numeric(14,2), due_date, statement_snapshot jsonb, entity_snapshot jsonb, contractor_snapshot jsonb, agreement_version_id → offer_letter_versions, document_version_id, statement_document_version_id, external_number text, confirmed_at, submitted_at, supersedes_id → invoices, idempotency_key uuid unique, created_by, created_at, updated_at)`.
  - Partial unique: `(employee_id, period_start, period_end, kind) where status not in ('cancelled')`.
- **`invoice_lines`:** `(id, invoice_id, position, kind enum base|additional|reimbursement, description, hours numeric(12,4) null, rate numeric(12,4) null, amount numeric(14,2), receipt_document_version_id null)`.
- **`invoice_adjustments`:** `(id, invoice_id, amount numeric(14,2) (signed, ≠0), reason (5..500), recorded_by, created_at)`. Insert-only, admin only.
- **`invoice_events`:** `(id, invoice_id, from_status, to_status, line_id null, note, actor_id, created_at)`. This is the audit trail for every transition and every disputed line.
- **`invoice_amount_due(p_invoice) returns numeric`:** `total + sum(adjustments)`.
- **`invoice_outstanding(p_invoice)`:** due minus the sum of `payments.amount_sent` (T7). Until T7 lands it returns the amount due.
- **`invoice_sequences`** `(employee_id, year_month char(7), last int, primary key (employee_id, year_month))`. `next_invoice_number(p_employee, p_period_end)` fills the pattern tokens `{contractorCode}`, `{YYYY}`, `{MM}` and `{seq:N}` from `employee_code` and the period's month. For example, `CTR001` in 2026-12 gives `KM-CTR001-2026-12-001`.
- **Freeze trigger:**
  - Once `status <> 'draft'`, only these may change: `status`, `updated_at`, and `document_version_id`/`statement_document_version_id` from null to a value. Anything else raises `55000`.
  - Lines are insert-only once their invoice is past `draft`.
  - Transitions go only through `review_invoice` and the T7 payment function, enforced by checking a transaction-local GUC set by those functions.
- **`prepare_invoice(p_period_start, p_period_end, p_kind, p_reimbursements jsonb, p_idempotency uuid) returns uuid`:**
  - Called by the contractor, for themselves only.
  - Refuses with `55000` and a clear reason when:
    - the period is not a full calendar month;
    - today (reporting tz) is before `period_end - invoice_request_opens_days_before`;
    - `entity_issue_blockers()` is non-empty;
    - there is no accepted agreement of a contractor type;
    - the statement has the warning `target_missing` or `no_terms`;
    - a live standard invoice exists and `p_kind='standard'`.
  - Supplementary invoices bill only the approved hours, and the amount, beyond what live invoices for the period already cover. They are refused when that difference is ≤ 0.
  - Reimbursement lines (≤10, each with a description, an amount > 0 and an optional receipt version) are allowed only when the terms have `reimbursements_allowed`.
  - It creates or **replaces** the caller's `draft` for that period and kind. A draft is never shown to admins.
  - The same idempotency key returns the same id.
- **`submit_invoice(p_invoice uuid, p_statement_total numeric, p_external_number text null) returns text`:**
  - Called by the contractor. It recomputes the statement.
  - If the total differs from `p_statement_total`, it raises `40001` ("Your hours changed — review the preview again").
  - Otherwise it freezes the snapshots, assigns the number, sets `confirmed_at`, `submitted_at`, `due_date = submitted date + payment_terms_days` and `status='submitted'`, inserts an event, and returns the number.
  - A double submit returns the same number and does not create a second invoice.
- **`review_invoice(p_invoice, p_action enum start_review|request_changes|approve|dispute_line|cancel, p_note text, p_line uuid null)`:**
  - Admin only.
  - Transitions:
    - `submitted` → `under_review`;
    - `submitted` or `under_review` → `changes_requested`, `approved_for_payment` or `cancelled`;
    - `dispute_line` only logs an event with the line and the reason (required) and leaves the status unchanged.
  - `request_changes` and `dispute_line` require a note (≥5 characters).
  - **Resubmitting after `changes_requested`:** the contractor's next `prepare_invoice` for that period cancels the old invoice in the same transaction. The new one gets `supersedes_id` and a new sequence number.
- **`record_invoice_adjustment(p_invoice, p_amount, p_reason)`:** admin only, allowed in `under_review` or `approved_for_payment`.
- **PDFs** (`lib/finance/invoice-pdf.tsx`, which reuses the branding and layout from `lib/offers/pdf.tsx`):
  - The **Service Invoice** shows:
    - number, issue date, billing period and due date;
    - the issuer (contractor legal name or business name, address, contractor ID, tax identifiers as entered);
    - the customer (the entity snapshot: legal/trading name, address, ABN/ACN only when set);
    - the service description (`service_title`) and agreement reference, with the version number and checksum prefix;
    - the lines (contracted and approved hours, rate, amount), reimbursements and total;
    - currency, payment terms and payment instructions ("Payment to the account on file ending ••1234");
    - the footer "No GST, PAYG withholding or superannuation has been applied."
  - A **Service-hours statement** PDF is rendered from the same snapshot.
  - Both are stored as `employee_documents` (types `invoice` and `service_statement`), visible to the contractor, and linked by the allowed one-time update.
  - If PDF rendering fails, the invoice stays `submitted` with a null `document_version_id`. The admin page shows "PDF pending" with a "Regenerate" action that renders again from the snapshot. The cron tick retries it once per tick.
- **External invoices:**
  - On the preview, the contractor can choose "I'll attach my own invoice". They upload a PDF and enter their invoice number.
  - Then `source='external'`, `external_number` is set, and the uploaded file becomes `document_version_id`.
  - The statement PDF is still generated.
- **Staff "Request payment" page:**
  - The preview shows the full breakdown, with exceptions listed separately and the note "Unapproved days aren't included. You can request a correction, wait for approval, or invoice the approved amount now and add a supplementary invoice later."
  - Then the reimbursement editor and the confirmation checkbox "I confirm these details are accurate".
  - Then Submit.
- **Admin Finance:**
  - Tabs: Overview, Invoices, Payments (T7), Outstanding.
  - **Overview:** cards per currency, never summed across currencies: pending review, approved, overdue (`due_date < today` and not `paid`/`cancelled`), outstanding total, and paid this month.
  - **Invoices:** a searchable register (number, contractor, period, status, total) with URL-param filters.
  - **Invoice detail page** shows:
    - the agreement version link;
    - the statement snapshot (the frozen `StatementView`, not live data);
    - links to that period's attendance and work updates;
    - completed tasks;
    - lines, adjustments and events;
    - the PDFs;
    - payment history (T7);
    - action buttons.
- **Notifications** (dedupe key `invoice:<id>:<event>`):
  - Submitted → admins (in-app plus email).
  - Changes requested, approved, and a disputed line → the contractor (in-app plus email).
  - The cron tick sends, once a day, "Invoice overdue" to admins per overdue invoice (dedupe by date) and "Payment request open" to contractors on the opening day.
  - Titles never contain amounts.

- [ ] Write pgTAP `018`:
  - prepare → submit gives a number in the format `KM-<code>-YYYY-MM-001`;
  - submitting the same invoice twice returns the same number with a single row;
  - a second standard invoice for the period raises `23505` or is refused;
  - after submission, updating `total`, `statement_snapshot` or a line raises `55000`;
  - after inserting new fee terms and editing `org_settings.legal_name`, the snapshot and lines are unchanged (Review Focus 2);
  - contractor B can't select A's invoice, lines or events;
  - a contractor calling `review_invoice` raises `42501`;
  - an illegal transition (`paid` → `under_review`) raises;
  - `dispute_line` without a note raises;
  - a supplementary invoice bills only newly approved hours;
  - resubmitting after `changes_requested` cancels the old invoice and links `supersedes_id`;
  - submitting with a stale `p_statement_total` raises `40001`;
  - with entity blockers present, prepare raises `55000`.
- [ ] Write unit tests: the invoice-number pattern renders `{seq:3}` as `001` and `{seq:4}` as `0001`, and an unknown token is left literal (mirrors the SQL; one shared fixture list).
- [ ] Write integration tests:
  - the full flow through server actions, with the PDF stored and readable by the owner and denied to another contractor through `/api/documents/[versionId]`;
  - a double submit gives one invoice.
- [ ] Implement and test. Extend e2e: the contractor requests payment, reviews and confirms, and sees the invoice; the admin opens Finance → Invoices → detail, requests changes, the contractor resubmits, and the admin approves.
- [ ] Commit `feat(p5): payment requests, service invoices, admin review`.

### Task 7: Payment recording, confirmations and financial history

**Files:**
- Migration `20261206000600_phase5_payments.sql`.
- `lib/finance/{payments.ts,payment-actions.ts,confirmation-pdf.tsx}`.
- `components/finance/{record-payment-dialog.tsx,payment-history.tsx}`.
- The Finance → Payments tab.
- Staff Payments → History.
- Tests: `supabase/tests/019_phase5_payments.sql`, `tests/integration/payments.test.ts`.

**Produces:**
- **`payments`:**
  - Columns: `(id, invoice_id, confirmation_no text unique, paid_on date, method enum bank_transfer|wise|other, amount_sent numeric(14,2) > 0, currency char(3), amount_received numeric(14,2) null, recipient_currency char(3) null, aud_debited numeric(14,2) null, fx_rate numeric(18,8) null, fees numeric(14,2) null, fee_currency char(3) null, transaction_ref text, receipt_document_version_id null, notes, recorded_by, recorded_at, verification enum recorded|verified|acknowledged|disputed default recorded, verified_by, verified_at, contractor_ack_at, discrepancy_note, confirmation_document_version_id null, idempotency_key uuid unique)`.
  - Money columns are immutable after insert. Only the verification fields and the one-time link to the confirmation document may change.
- **`record_payment(p_invoice, p_paid_on, p_method, p_amount_sent, p_currency, p_amount_received, p_recipient_currency, p_aud_debited, p_fx_rate, p_fees, p_fee_currency, p_transaction_ref, p_notes, p_idempotency) returns uuid`:**
  - Admin only. It locks the invoice `for update`.
  - Requires status `approved_for_payment` or `partially_paid`.
  - Requires `p_currency = invoice.currency` (`22023`).
  - Requires `p_amount_sent <= invoice_outstanding` (`22023`, "exceeds outstanding").
  - Sets the status to `paid` when the outstanding balance reaches 0, else `partially_paid`, and logs an `invoice_events` row.
  - Confirmation number format: `PC-<invoice number>-<n>`.
  - The same idempotency key returns the same id.
- **`verify_payment(p_id)`:** admin only. Moves `recorded` to `verified`.
- **`acknowledge_payment(p_id, p_ok bool, p_note text)`:**
  - Called by the invoice's contractor.
  - `p_ok` moves `recorded|verified` to `acknowledged`.
  - Otherwise the status becomes `disputed` with a required note, and admins are notified.
- **The transfer receipt** is uploaded via the documents flow with type `transfer_receipt` and `visible_to_employee=false`. The contractor sees only "Transfer evidence on file".
- **The Payment Confirmation PDF** shows:
  - the confirmation number and invoice reference;
  - the contractor's identity and billing period;
  - the service description;
  - the invoice amount (the amount due), the payment amount and currency, and the outstanding balance after this payment;
  - the payment date, method and transaction reference;
  - the entity snapshot taken from the invoice;
  - the authorising admin's name and the issue date;
  - the line "Transfer evidence held by KidneyMate (ref <receipt version id prefix>)".
  - It is stored as type `payment_confirmation`, visible to the contractor. A render failure is retried the same way as T6.
- **The status distinction is visible everywhere:** "Recorded by admin", "Verified", "Receipt confirmed by you", "Discrepancy reported".
- **Financial history:**
  - The admin profile Finance tab and the staff Payments → History list invoices and payments with their PDFs.
  - Offboarding never deletes anything. With the employee archived, an admin can still read everything.
- **Notifications:**
  - Payment recorded → the contractor (in-app plus email).
  - Discrepancy reported → admins.

- [ ] Write pgTAP `019`:
  - recording against a `submitted` invoice raises;
  - a currency mismatch raises;
  - an overpayment raises;
  - 10,000 of 23,437.50 gives `partially_paid` with outstanding 13,437.50, and a further 13,437.50 gives `paid` with 0;
  - an adjustment of −437.50 before payment makes 23,000.00 enough to reach `paid`;
  - an idempotent retry produces one row;
  - updating `amount_sent` raises;
  - another contractor can't select the payment or acknowledge it;
  - acknowledging as disputed without a note raises;
  - with the employee archived (`app_users.status='archived'`), an admin still selects their invoices and payments (Review Focus 4 and "history survives offboarding").
- [ ] Write an integration test: record a payment, then the confirmation PDF exists, the contractor can download it, and another contractor gets 404 from `/api/documents/[id]`.
- [ ] Implement and test. Extend e2e: the admin records a partial payment and then the rest, and the contractor downloads the confirmation and acknowledges it.
- [ ] Commit `feat(p5): payment recording and confirmations`.

### Task 8: Reports, CSV exports and retention

**Files:**
- Migration `20261206000700_phase5_reports.sql`.
- `app/admin/(app)/reports/page.tsx`.
- `app/api/reports/[report]/route.ts`.
- `lib/finance/{reports.ts,csv.ts}`.
- A Settings → Retention section.
- Tests: `supabase/tests/020_phase5_reports.sql`, `tests/unit/csv.test.ts`, `tests/integration/reports.test.ts`.

**Produces:**
- **Period presets** (`reports.ts` `resolvePeriod(preset, ref)`):
  - `month`, `calendar_year`, `au_financial_year` (1 July – 30 June: for example, 2026-12-06 falls in FY 2026-07-01..2027-06-30) and `custom`.
- **SQL functions** (admin only, `security definer`, each taking `(p_from date, p_to date)`):
  - `report_invoices`: rows by invoice. Filtered on `period_end` within the range.
  - `report_payments`: rows by payment, including AUD debited, FX, fees and the transaction ref. Filtered on `paid_on`.
  - `report_service_hours`: per contractor and month, approved hours, contracted fee and statement total, taken from frozen snapshots where an invoice exists, otherwise live.
  - `report_outstanding`: invoices with outstanding > 0 at `p_to`.
  - `report_aud_expenditure`: payments with `aud_debited`, fees and the implied rate.
  - Every function returns `currency` per row. Totals are grouped by currency, and AUD expenditure is only ever summed from `aud_debited`.
- **Reports page:**
  - A preset picker.
  - Totals per currency for invoiced vs paid vs outstanding (invoiced spend is shown separately from actual payments).
  - Tables, and one "Download CSV" per report.
- **`csv.ts`:**
  - `toCsv(headers, rows)` follows RFC 4180 quoting.
  - Cells starting with `=`, `+`, `-` or `@` are prefixed with `'`.
  - Numbers are passed as the SQL strings, unformatted.
  - The route handler is admin only (session plus aal2), sends `Content-Disposition: attachment` and `Cache-Control: no-store`, and its filename is `<report>_<from>_<to>.csv`.
- **Retention:**
  - Table: `retention_policies (record_type text primary key, years int null (null = keep indefinitely), legal_hold bool default false, notes)`.
  - Seed:
    - invoices 5;
    - payments 5;
    - service statements 5;
    - transfer receipts 5;
    - agreements null;
    - IP contributions null;
    - compliance evidence 7.
  - View `retention_flags`: records whose policy has years set, no legal hold, and age measured from the end of the AU financial year of the record date. "Deletion is never automatic."
  - The Settings section lets an admin edit years (≥5 for financial types, enforced by a check) and legal hold, and shows the flagged counts.

- [ ] Write pgTAP `020`:
  - a contractor calling any `report_*` gets `42501`;
  - BDT and AUD invoices come back as separate currency rows;
  - the outstanding report matches `invoice_outstanding`;
  - the AU FY boundary includes 2027-06-30 and excludes 2027-07-01;
  - `retention_policies` refuses `years=3` for invoices;
  - a legal hold removes the record from `retention_flags`.
- [ ] Write unit tests:
  - `toCsv` quotes commas, quotes and newlines;
  - `=SUM(A1)` becomes `'=SUM(A1)`;
  - `resolvePeriod('au_financial_year', 2026-12-06)` returns 2026-07-01..2027-06-30.
- [ ] Write an integration test: the invoices CSV for a seeded month reconciles, meaning its row sum equals `report_invoices`' total per currency.
- [ ] Implement and test. Commit `feat(p5): finance reports, CSV exports, retention flags`.

### Task 9: Drive archiving to restricted folders, notifications wrap-up, docs

**Files:**
- Migration `20261206000800_phase5_drive.sql`.
- `lib/drive/{sync.ts,folders.ts,client.ts,restricted.ts}`.
- `components/settings/google-drive-card.tsx`.
- `README.md`, `docs/checklist.md`, `.env.example`.
- Tests: `supabase/tests/021_phase5_drive.sql`, `tests/unit/drive-finance-paths.test.ts`, `tests/integration/drive-finance-sync.test.ts` (mocked Drive client, the same way Phase 4 does it).

**Produces:**
- **`drive_sync_jobs` changes:**
  - `work_update_id` becomes nullable.
  - New columns: `document_version_id uuid unique null` and `destination text check in ('agreements','invoices','service_hours','payment_confirmations','transfer_evidence','security_access')`.
  - Check: exactly one of `work_update_id` and `document_version_id` is set.
- **Restricted folders** are stored in `integration_credentials.config.restricted`, as `{ "01": {folderId, verifiedAt, verifiedBy}, "03": …, "05": … }`.
- **`verifyRestrictedFolder(code, folderId)`:**
  - Uses Drive `permissions.list` on the folder.
  - Refuses when:
    - any permission has type `anyone` or `domain`;
    - the folder equals the work-update folder;
    - the folder is the same as another destination.
  - Otherwise it shows the list of people with access and requires the admin to tick "Only these people should see financial records" before saving.
  - Uploads for a destination are queued only when its folder is verified. Otherwise the document's sync status shows `not_configured`, and that never blocks anything (`C§8`).
- **Paths** (`buildFinancePath`, pure and unit-tested):
  - `01`: `<Name> — <CODE>/<Agreement type label>/`
  - `03`: `<YYYY>/<MM>/<Name> — <CODE>/{Invoices|Service Hours|Payment Confirmations|Transfer Evidence}/`
  - `05`: `<Name> — <CODE>/`
- **Filenames:** `<CODE>_<YYYY-MM>_<docref>.pdf`, where docref is the invoice number, confirmation number or agreement type + version.
- `02` (identity, tax and banking records) is never queued, enforced by a check. `04` stays the Phase 4 work-update flow. IP contribution references live in the database only.
- **Queueing:** jobs are enqueued when T4, T6 and T7 store their PDFs and receipts. They use the same claim, back-off, 10-attempt limit and manual retry as Phase 4, reusing `claim_drive_sync_job` (extended to the new rows) and `drainDriveJobs`.
- **Failure notification:** a failed finance sync notifies admins ("Drive sync failed", no file names), with dedupe per job.
- **Staged files:** they stay in private Supabase storage (they are already the source of truth), so no staging bucket is needed.
- **Notifications audit:** grep-verify that no finance or compliance event kind is routed to Discord. If the Discord webhook path exists, add an allowlist test (`tests/unit/discord-allowlist.test.ts`).
- **Docs:**
  - **README** "Phase 5 configuration":
    - legal entity fields and what blocks issuing;
    - restricted folder setup and verification;
    - invoice numbering;
    - retention;
    - what is not automated (banking, tax);
    - "compliance tracking is not legal advice".
  - **Checklist:**
    - owner inputs still needed (entity details, agreement wording, Google OAuth credentials, restricted folder IDs);
    - untested integrations clearly marked (live Google Drive and email are untested until credentials exist).

- [ ] Write pgTAP `021`:
  - queueing a `02`/identity document is impossible;
  - a document version can't be queued twice (`23505`);
  - the exactly-one check holds.
- [ ] Write unit tests: the paths and filenames for each destination, and names with `/` are sanitised.
- [ ] Write an integration test (mocked client): an invoice PDF is synced to `03/2026/12/…/Invoices/KM-…pdf`; a Drive outage leaves the invoice submitted and the job `queued` with back-off; an unverified folder means no job.
- [ ] Run the full verification: lint, typecheck, unit, integration, pgTAP, e2e (desktop + Pixel 7), build, and a fresh-DB migration run on a throwaway Supabase in the scratchpad (never reset the user's DB).
- [ ] Commit `feat(p5): restricted Drive archiving, docs`.

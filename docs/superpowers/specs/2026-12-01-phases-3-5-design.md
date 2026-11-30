# Phases 3–5 — Design (attendance, operations, contractor finance)

Date: 2026-12-01 · Status: awaiting approval
Builds on `2026-11-30-kidneymate-hr-platform-design.md`, which remains authoritative for anything not restated here.

Requirements:
- `docs/requirements.md` (`R§n`)
- `docs/requirements-contractor-finance.md` (`C§n`, verbatim)

## Intent

- **Phases 3 and 4.** Finish the original platform: availability, attendance and approvals (Phase 3); work updates with Google Drive, tasks, requests and notifications (Phase 4).
- **Phase 5.** Turn it into a tool that also manages overseas contractors and pays them. That covers agreements, compliance, service fees, monthly statements, invoices and recorded payments.
- **Who it serves.** The owner decided the app manages **both contractors and employees**. Wording and documents follow each person's engagement type.

Non-goals and anti-goals are as in the original design, plus `C§10`:
- no payroll, banking automation, tax filing or accounting system;
- never claim legal compliance;
- never invent registration identifiers.

## Order (why)

- Contractor statements and invoices are computed from **approved attendance**, so Phase 3 must exist first.
- Phase 3 and Phase 4 are largely independent. They are built **in parallel on separate branches** and merged in order.
- **Contractor wording is built into Phases 3–4 from the start**, so nothing is renamed later.

## Cross-cutting decisions

### Engagement type
- `employees.engagement_type` is `'employee' | 'contractor'`, NOT NULL, default `'employee'`, so existing rows are not reclassified (`C§1`).
- Tables keep their current names. Renaming them is churn with no user benefit.

### Wording
- `lib/terms.ts` exposes `terms(engagementType)`, which returns labels: Employee/Contractor, Employment/Service engagement, Salary/Service fee, Offer letter/Service agreement, Timesheet/Service-hours statement, Payslip/Payment confirmation.
- Shared screens such as the directory and nav use neutral words. The admin nav **"Employees" becomes "People"**, with a type filter.
- Per-person screens use `terms()`.
- Clock On, Start Break, End Break and Clock Off keep their names.

### Navigation
- **Admin:** Overview, People, Attendance, Availability, Approvals, Work Updates, Tasks, Finance, Requests, Reports, Settings.
- **Staff:** Home, Attendance, Availability, Tasks, Work Updates, Payments (contractors only), Agreements, Requests, Profile.
- Each section appears only when its phase lands.

### Money
- All amounts are `numeric(14,2)` plus an ISO currency. Fee calculations run in Postgres functions over `numeric`, so there is no JS floating point.
- Rounding is half-up to 2 decimals, applied once on the final line amount.
- Rates are effective-dated rows and are never updated in place.

### Banking details
- Banking details are encrypted in the application: AES-256-GCM, with a key derived by HKDF from `APP_ENCRYPTION_KEY` with info `bank-details`.
- They are stored as ciphertext columns. Only admins can decrypt, server-side, and the UI shows masked values (last 4 digits).
- A contractor's change creates a **pending change request**. It takes effect only after admin approval, and both the request and the approval are audited (`C§2`).

### Agreements
- Phase 2's offer-letter machinery is generalised, not duplicated:
  - `offer_letters` gains `agreement_type` (enum: `offer_letter` plus the 8 contractor types in `C§3`) and `checksum`, the sha256 of the issued PDF.
  - A signed-copy upload goes in as a document version of type `signed_agreement`.
- Templates gain `agreement_type`.
- The existing trigger that freezes answered offers, the versions and the drafts all carry over. Variations are new agreements that link to their parent.

### Documents and Drive
- Phase 4 builds the Drive integration from the original design §10.
- Phase 5 adds **separate restricted destination folders** (`C§8` 01–05) configured in Settings. Sensitive identity and banking records stay in private Supabase storage and never go to Drive.

### Notifications
- Phase 4 builds one `notifications` table plus an email/Discord outbox (original design §11).
- Phase 5 only adds event types. Discord never carries financial or compliance content.

## Phase 3 — Availability & attendance

Exactly the original design §7–9 and `R§8–12`, with no change in scope. Contractor-specific: approved availability **never** changes contractual service-hour targets (`C§4`).

## Phase 4 — Work updates, Drive, tasks, requests, notifications

Exactly the original design §10–11 and `R§13–15`, `R§19`. Requests also cover "Payment request" questions later; Phase 5 adds the type.

## Phase 5 — Contractor & finance (`C§2`–`C§9`)

Built in the order of `C§10`. The key structures:

**Contractor profile additions** (columns on `employees`, nullable):
- legal name, tax residency, business status (`individual|registered_business`), business name, tax identifiers (jsonb);
- service title, scope, agreement reference, expiry date.

**Settings → Legal Entity & Billing** (`org_settings` columns): trading and legal names, ABN, ACN, GST status, registered address and country, billing email, payment and reporting currencies, payment terms, and invoice number pattern (default `KM-{contractorCode}-{YYYY}-{MM}-{seq:3}`).
- Issued documents snapshot the entity details.
- Issuing is blocked while required fields are blank; previews are allowed.

**Service fee terms**: `service_fee_terms (employee_id, effective_from, method ('proportional_monthly'|'fixed_monthly'|'hourly'), monthly_fee, hourly_rate, currency, weekly_target_hours, monthly_target_hours, target_basis ('fixed'|'calendar'|'agreed'), additional_hours_policy ('standard_rate'|'separate_rate'|'included'|'requires_approval'), additional_rate, payment_frequency, payment_terms_days, reason, agreement_id, created_by)`.
- Insert-only.
- A mid-month change splits the period by effective date.

**Statement calculation**: `service_statement(employee_id, period_start, period_end)` is a SQL function returning the hours buckets and line amounts.
- Approved hours come from Phase 3's latest approved day versions. Pending, disputed and additional hours are reported separately.
- The test fixtures pin `C§10`:
  - BDT 25,000 / 160 = 156.25 per hour;
  - 150 h = 23,437.50;
  - 120 h = 18,750.

**Invoices**: `invoices` (unique `(employee_id, period_start, period_end, kind)` where kind is `standard|supplementary`), plus `invoice_lines`.
- On submit, the invoice freezes: calculation snapshot jsonb, entity snapshot, agreement version id, PDF document version, contractor confirmation timestamp.
- Statuses are exactly `C§6`. A trigger forbids edits after `submitted` except status transitions and payment linkage.
- Invoice numbers come from a per-contractor, per-month sequence.

**Payments**: `payments` (invoice_id, date, method, amount_sent, currency, amount_received, recipient_currency, aud_debited, fx_rate, fees, transaction_ref, receipt document, notes, recorded_by, verified_at, contractor_ack_at, discrepancy_note).
- The outstanding balance is computed, never stored.
- `Paid` only when settled ≥ the amount due.
- A Payment Confirmation PDF is generated per payment.

**Compliance, IP and access registers**: three small tables with status enums from `C§3`, evidence linked as document versions, and the reviewer and timestamps. The IP register links to existing task and work-update ids (no duplicate entry).

**Reports**: SQL views covering monthly, calendar-year, Australian financial-year and custom ranges, grouped by currency (never summed across currencies), with CSV exports.

**Retention**: `retention_policies` (record type, years, legal hold). Deletion is never automatic; the app only flags records past retention.

## Approaches considered

- **Generalise vs duplicate (agreements).** Extending offer letters keeps one PDF/version/accept pipeline that is already reviewed and hardened. A parallel "agreements" stack would double the code and the review surface. **Chosen: generalise.**
- **Rename tables vs keep names.** Renaming `employees` to `people` touches every query and migration for no user-visible gain. **Chosen: keep the names, change the labels.**
- **Money in JS vs SQL.** JS numbers are floats, and a decimal library adds a dependency. Postgres `numeric` is already there and exact. **Chosen: SQL functions.**
- **Phases 3 and 4 sequential vs parallel.** Parallel branches halve wall time, and the only coupling (the clock-off work-update prompt) is a small merge step. **Chosen: parallel.**

## Builder's calls

| Decision | Choice |
|---|---|
| Admin nav label | "People" (mixed workforce), with an Employees / Contractors filter |
| Default engagement type for existing rows | `employee` |
| Invoice issuer | The contractor; KidneyMate is the customer. Titled "Service Invoice". No GST, PAYG or super applied automatically. |
| Payment verification | `recorded` (admin entered) → `verified` (admin confirms it cleared) → `acknowledged` (contractor confirms) |
| Encryption key separation | HKDF subkeys per purpose from `APP_ENCRYPTION_KEY` |

## Inputs still needed from the owner (non-blocking until Phase 5)

- Legal entity details: legal name, ABN or ACN if any, GST status, registered address, signatory. They stay blank until provided, and issuing is blocked until then.
- Template wording for the 8 contractor agreement types. Placeholders are seeded and clearly marked "template — review with your adviser".
- Google Drive restricted folder IDs for destinations 01–05 (Phase 5), and Google OAuth credentials (Phase 4).

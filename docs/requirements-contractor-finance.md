# KidneyMate — Contractor Management, Compliance & Finance Update
1. Objective and scope
Extend the existing KidneyMate HR & Workforce Management Platform to manage overseas independent service contractors, initially based in Bangladesh, through KidneyMate's Australian business.
Preserve existing authentication, separate portals, cloud infrastructure, attendance, availability, tasks, work updates, notifications and Google Drive integration.
Inspect the repository first. Reuse existing components, database structures and services. Do not rebuild working functionality.
For genuine contractor engagements, replace employee terminology with contractor terminology:

* Employee → Contractor
* Employment → Service engagement
* Salary → Service fee
* Wage → Service rate
* Offer letter → Service agreement
* Timesheet → Service-hours statement
* Salary request → Payment request
* Payslip → Payment confirmation

Retain Clock On, Start Break, End Break and Clock Off controls.
Maintain an engagement classification field. Do not automatically reclassify existing employees, invalidate signed agreements or assume that contractor terminology establishes legal contractor status.
2. Contractor profiles and legal entity settings
Extend existing profiles to include:

* Contractor ID, legal name, contact details, address, country, tax residency, LinkedIn, portfolio and existing onboarding information.
* Individual or registered business status, business name and applicable tax identifiers.
* Service title, department, scope, engagement classification, commencement date, expiry date and agreement reference.
* Weekly/monthly service-hour targets, service fee, currency, calculation method, payment frequency and payment terms.
* Bank account holder, bank, branch, account number, SWIFT/BIC, routing information and preferred payment method.
* Compliance status, supporting documents and engagement history.

Allow individuals to contract under their legal names without requiring a registered business or Australian ABN/ACN unless applicable.
Protect banking information and require administrator approval and audit records for payment-detail changes.
Add Legal Entity & Billing settings:

* Trading and registered legal entity names
* ABN, ACN and GST registration status
* Registered address and country
* Billing email, logo and authorised signatory
* Payment/reporting currencies and payment terms
* Invoice numbering configuration

Use KidneyMate as the initial trading name. Leave unavailable business details blank and configurable. Never invent registration identifiers.
Allow document previews before registration details are completed, but prevent production issuance where required information is missing. Preserve historical entity details on issued documents.
3. Agreements, compliance and intellectual property
Replace offer-letter functionality for contractors with an Agreements module.
Support editable templates for:

* Independent Contractor Agreement
* Statement of Work (SOW)
* Intellectual Property Assignment
* Non-Disclosure Agreement (NDA)
* Information Security Agreement
* Contractor Information and Tax Residency Declaration
* Agreement Variation
* Termination Notice

Allow IP, confidentiality and security clauses to be combined into one comprehensive service agreement.
Automatically populate templates using contractor and organisation information, including scope, deliverables, duration, service-hour targets, fees, payment terms, legal obligations and termination provisions.
Workflow: select contractor → select template → populate → edit → preview → generate branded PDF → issue through portal/email → contractor accepts, declines or uploads signed copy.
Track agreement status, version, checksum, parties, issue date, acceptance timestamp and signed documents. Preserve accepted versions; changes require a new version or variation. Do not misrepresent digital acknowledgement as certified electronic signing.
Compliance checklist
Track classification assessment, identity, tax residency, signed agreements, IP assignment, confidentiality, information security, SOW, verified payment details, access permissions and offboarding.
Statuses: Pending, Completed, Requires Review, Not Applicable, Expired.
Require supporting evidence or administrator confirmation.
IP contribution register
Link contractor contributions to existing tasks, work updates and applicable IP agreements.
Record contributor, date, project/component, contribution description, repository/Figma/document references, pre-existing IP, third-party/open-source materials and administrator review.
Avoid duplicate data entry.
Access register
Track access to GitHub, Figma, Discord, Google Drive, development/staging infrastructure and other internal systems, including permission level, authorising administrator and grant/revocation dates.
Restrict offshore access to identifiable production patient data by default. Keep HR infrastructure separate from clinical systems.
4. Service fee configuration and calculations
Allow administrators to configure contractor-specific:

* Monthly service fee
* Weekly and monthly service-hour targets
* Hourly service rate
* Currency and payment frequency
* Calculation method
* Additional-hours and reimbursement policies
* Payment terms and effective date

Development example:

* Weekly target: 40 hours
* Monthly target: 160 hours
* Monthly fee: BDT 25,000
* Payment frequency: Monthly

Do not hardcode these values.
Support three contractual calculation methods:
Proportional monthly fee
Hourly equivalent = Monthly fee / Monthly target hours.
Payable fee = Approved billable hours × Hourly equivalent.
Example: BDT 25,000 / 160 = BDT 156.25/hour.

* 160 hours = BDT 25,000
* 150 hours = BDT 23,437.50
* 120 hours = BDT 18,750

Fixed monthly fee
Pay the contracted amount according to agreed service requirements or deliverables. Do not automatically deduct for fewer hours unless contractually agreed.
Hourly service fee
Pay approved billable hours × Contracted hourly rate.
Configure additional hours to use the standard rate, separate rate, inclusion in the fixed fee or separate approval, according to the agreement.
Support fixed monthly targets, calendar-based targets and explicitly agreed monthly targets. Do not assume every month contains exactly four weeks.
Approved availability must not automatically modify contractual service-hour targets.
Maintain effective-dated rate history, including previous/new values, reason, administrator and agreement variation. Handle mid-month rate changes correctly without retrospectively altering issued invoices.
Use server-side decimal arithmetic and consistent currency rounding.
5. Monthly service statement and payment requests
Add a Payments section to the Contractor Portal.
Automatically generate monthly service statements using existing availability, attendance, approved hours, tasks and work updates.
Display:

* Billing period and contracted hours/fee
* Approved availability
* Recorded, approved, pending, disputed and additional hours
* Recorded breaks
* Daily/weekly breakdown
* Completed tasks and work updates
* Applicable service rates
* Estimated, invoiced, approved, paid and outstanding amounts

Update estimated payments whenever approved service hours change.
Default to calendar-month billing. Allow configurable billing periods, submission deadlines, request opening dates and payment due dates.
Request Payment workflow
At the end of the billing period:

1. Contractor clicks Request Payment.
2. Retrieve applicable agreement, rates and approved billable hours.
3. Calculate contracted fees, approved additional charges, reimbursements and applicable taxes.
4. Display outstanding attendance exceptions separately.
5. Generate an invoice preview with a complete calculation breakdown.
6. Contractor reviews and confirms accuracy.
7. Generate the invoice PDF and submit it to the Admin Portal.
8. Notify the administrator and archive the invoice securely.

Allow contractors to request corrections, wait for pending approvals or invoice undisputed amounts where permitted.
Unresolved attendance must not automatically eliminate contractual payment entitlements.
Support supplementary invoices and agreed adjustments for subsequently approved hours.
Prevent duplicate invoices for the same contractor and billing period.
6. Invoice generation and administrative review
Generate professional PDF Service Invoices on behalf of contractors after their confirmation.
The contractor is the service provider and invoice issuer; KidneyMate is the customer.
Include:

* Unique invoice number, issue date, billing period and due date
* Contractor legal name, address, ID and applicable tax identifiers
* KidneyMate entity name, address and applicable registration identifiers
* Service description and agreement reference
* Contracted and approved billable hours
* Service rate and contracted fee
* Additional charges, reimbursements and applicable taxes
* Total payable, currency, payment terms and instructions

Example invoice number: KM-CTR001-2026-12-001.
Use Service Invoice rather than Tax Invoice unless applicable tax-invoice requirements have been established.
Support externally issued contractor invoices where necessary. Do not automatically apply GST, PAYG withholding, superannuation or payroll deductions without verified applicability.
Freeze submitted invoice details, agreement version, calculation snapshot, line items, entity information, PDF and contractor confirmation.
Changes require a controlled revision, replacement or supplementary invoice. Never silently modify submitted invoices.
Admin Finance module
Provide a searchable invoice register and dashboard showing pending reviews, approved invoices, overdue invoices, outstanding balances and completed payments, grouped by currency.
Opening an invoice must display its agreement, monthly service statement, attendance records, work updates, completed tasks, calculation breakdown, PDF and payment history.
Administrator actions:

* Approve for payment
* Request clarification or corrections
* Dispute specific items with reasons
* Record agreed adjustments
* Record payments
* Download documents

Statuses: Draft, Submitted, Under Review, Changes Requested, Approved for Payment, Partially Paid, Paid, Cancelled.
Audit all status changes.
7. Payment recording and confirmations
Payments will be transferred externally through Wise Business, banks or other authorised providers. Do not implement banking automation.
After transferring funds, the administrator selects Record Payment and enters:

* Invoice reference
* Payment date and method
* Amount sent and currency
* Amount received and recipient currency, where confirmed
* Actual AUD amount debited
* Exchange rate and transfer fees, where applicable
* Transaction reference
* Supporting transfer receipt
* Optional notes

Support full and partial payments. Calculate outstanding balances accurately and mark invoices Paid only when the recorded settlement covers the amount due.
Automatically generate a branded Payment Confirmation PDF containing:

* Confirmation number and invoice reference
* Contractor identity and billing period
* Service description
* Invoice amount, payment amount and currency
* Outstanding balance
* Payment date, method and transaction reference
* KidneyMate entity information
* Authorising administrator and issue date
* Restricted reference to transfer evidence

Notify the contractor and make the confirmation downloadable through their portal.
Allow contractors to acknowledge receipt or report discrepancies.
Distinguish administrator-recorded transfers from independently verified payments and confirmed receipt of funds.
Maintain complete financial history after offboarding.
8. Google Drive storage, reporting and retention
Reuse the existing Google Drive API integration.
Existing work-update folder:
https://drive.google.com/drive/folders/1Ym550DVU_PL4gpmGMi9S0035C4MjOaWM?usp=sharing
Folder ID: 1Ym550DVU_PL4gpmGMi9S0035C4MjOaWM
Retain this destination for work updates.
Configure separate restricted Google Drive destinations for agreements and financial documents. Verify inherited permissions before enabling production uploads. Never expose financial documents through a team-shared folder.
Use the following organisation:
01 — Contractor Agreements

* Contractor Name — ID / Agreement Type / Documents

02 — Contractor Records

* Restricted identity, tax and banking records

03 — Invoices & Payments

* Year / Month / Contractor Name — ID / Invoices
* Year / Month / Contractor Name — ID / Service Hours
* Year / Month / Contractor Name — ID / Payment Confirmations
* Year / Month / Contractor Name — ID / Transfer Evidence

04 — Work & Deliverables

* Existing work-update destination and IP contribution references

05 — Security & Access

* Access permissions, security documents and offboarding records

Keep sensitive identity and banking records in private application storage or appropriately restricted storage.
Use predictable filenames containing contractor ID, billing period and document reference.
Maintain original documents, revisions and Google Drive identifiers in the application database. Prevent duplicate uploads, securely stage failed uploads, retry synchronisation and display upload status.
Google Drive outages must not interrupt attendance, invoicing or payment records. Contractors must not need individual Google accounts.
Financial reports
Support monthly, calendar-year, Australian financial-year (1 July–30 June) and custom date-range reports.
Include contractor, service category, approved hours, contracted fee, invoiced/paid/outstanding amounts, currencies, actual AUD expenditure, exchange rates, transfer fees, dates and transaction references.
Separate invoiced expenditure from actual payments.
Provide CSV exports for invoice registers, payment registers, service-hours/fee statements, outstanding invoices and AUD expenditure.
Do not aggregate different currencies without explicit conversion.
Compliance and retention
Track applicable classification, Australian/Bangladeshi employment obligations, PAYG withholding, superannuation, GST, TPAR, overseas taxation, international payments and cross-border privacy assessments.
Allow assessment statuses, notes and supporting evidence. Do not automatically declare legal compliance.
Support configurable retention periods, with at least five years for applicable Australian contractor/supplier tax records from the relevant statutory starting point. Allow longer retention and legal holds.
Preserve critical IP ownership and signed agreement records beyond ordinary financial retention periods.
9. Interface, notifications and security
Maintain the existing premium, minimalistic and responsive design.
Admin Portal navigation
Overview, Contractors, Attendance, Availability, Approvals, Work Updates, Tasks, Finance, Requests, Reports, Settings.
Contractor profile tabs: Overview, Personal Details, Engagement, Agreements, Compliance, Service Fees, Attendance, Work Updates, Financial History.
Finance tabs: Overview, Invoices, Payments, Outstanding.
Contractor Portal navigation
Home, Attendance, Availability, Tasks, Work Updates, Payments, Agreements, Requests, Profile.
Prioritise the current billing month's approved hours, estimated fee and Request Payment action.
Notifications
Reuse existing notifications for agreement issuance/acceptance, compliance requests, invoice availability/submission/approval/corrections, payment deadlines, overdue invoices, recorded payments, payment disputes and failed synchronisation.
Use in-app notifications primarily and email for important contractual and financial events.
Never expose financial, banking or compliance information through Discord.
Security and integrity
Enforce server-side role permissions and contractor-level data isolation.
Encrypt sensitive banking information, restrict document access, secure integration credentials and prevent public financial-document URLs.
Use transactions, uniqueness constraints and idempotent operations to prevent duplicate invoices, payments and uploads.
Preserve immutable issued-document snapshots and effective-dated service rates.
Audit agreement issuance, acceptance, rate changes, compliance decisions, invoice reviews, payment records and banking-detail changes.
Do not allow contractors to modify approved hours or agreed service rates.
10. Implementation and acceptance criteria
Extend the existing application in this order:

1. Contractor profiles, terminology, legal entity settings and service fees.
2. Agreements, compliance, IP contribution and access registers.
3. Monthly service statements and financial calculations.
4. Payment requests, invoice generation and administrative review.
5. Payment recording, confirmations and financial history.
6. Google Drive archiving, reports, security testing and deployment.

Use non-destructive database migrations. Preserve existing records and functionality.
Verify:

* Agreements populate correctly, generate PDFs, send emails and preserve accepted versions.
* Contractors can accept agreements and submit supporting documents.
* Compliance and IP records retain supporting evidence.
* BDT 25,000 / 160 hours produces BDT 156.25/hour.
* 160 approved hours produce BDT 25,000; 150 produce BDT 23,437.50.
* Fixed fees, additional hours, rate changes and disputed hours follow contractual terms.
* Availability changes do not overwrite contractual targets.
* Payment requests generate accurate, unique contractor-confirmed invoices.
* Historical invoices remain unchanged after rate or entity updates.
* Administrators can review invoices and record full/partial external payments.
* Contractors receive downloadable invoices and payment confirmations.
* Financial documents archive securely with retryable synchronisation.
* Financial reports and CSV exports reconcile correctly.
* Contractors cannot access another contractor's records.
* Historical records survive offboarding.
* Existing attendance, availability, tasks and work updates continue working.

Deliver working frontend/backend functionality, migrations, tests and concise configuration documentation.
Do not introduce payroll, recruitment, banking automation, automated tax filing, enterprise accounting or unnecessary infrastructure.
Keep the system practical for a small startup. Document unconfigured integrations, missing entity details and compliance matters requiring verification. Do not fabricate credentials, claim untested integrations work or represent the software as independently guaranteeing legal compliance.

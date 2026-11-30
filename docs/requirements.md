# KidneyMate — HR & Workforce Management Platform
1. Project objective
Build a complete, cloud-hosted internal HR and workforce management platform for KidneyMate.
The platform will replace the existing Discord-based timesheet system and provide a central location for managing employees, employment documents, onboarding, availability, attendance, daily work updates, task assignments, approvals and workforce reporting.
The application is initially intended for a small startup team. Prioritise simplicity, reliability, security, usability and minimal operating costs.
Build a fully functional application with real authentication, persistent data and working backend functionality. Do not build a static prototype.
The system must operate independently of the administrator's computer and remain accessible from mobile phones, tablets and desktop computers.
2. Application architecture
Create two separately accessible portals connected to a shared cloud backend and database.
Admin Portal
Proposed URL: `admin.kidneymate.com.au`
Used by the administrator to manage employees, employment records, attendance, approvals, availability, work updates, tasks and system settings.
Employee Portal
Proposed URL: `staff.kidneymate.com.au`
Used by employees to manage their profiles, availability, attendance, daily work updates, assigned tasks and requests.
Both portals should use a shared codebase where practical. Do not unnecessarily duplicate backend services or maintain separate databases.
Preferred technology stack

* Next.js with TypeScript
* Tailwind CSS
* shadcn/ui or an equivalent lightweight component library
* PostgreSQL through Supabase
* Supabase private storage for confidential employment documents
* Secure application-integrated authentication
* Google Drive API for work-update storage
* Resend for transactional emails
* Discord OAuth2 and notification integration
* Vercel or another suitable cloud hosting provider

Inspect the existing repository before making architectural decisions.
Use a modular architecture without introducing unnecessary microservices or infrastructure.
Prefer free-tier services that permit the intended business use. Verify current hosting restrictions, storage allowances and service limits before deployment.
Do not provision paid services without administrator approval.
3. User roles and access control
The application initially requires only two user roles.
Administrator
The administrator has access to:

* Employee management
* Employee onboarding
* Employment records and documents
* Offer letter generation
* Live attendance monitoring
* Availability approvals
* Attendance approvals and corrections
* Daily work updates
* Task management
* Employee requests
* Workforce reports
* Integrations and system settings

Employee
Employees have access to:

* Their own profile and employment information
* Their own employment documents
* Attendance dashboard
* Availability submission
* Attendance history
* Daily work updates
* Assigned tasks
* Requests and notifications
* Account settings

Employees must not be able to access another employee's private information or administrator functionality.
Enforce permissions on the server and database, not only through frontend navigation restrictions.
4. Authentication and employee accounts
Administrator account
Provide a dedicated, secure administrator login through the Admin Portal.
Require strong administrator credentials and multifactor authentication.
Do not allow public administrator registration.
Employee account creation
Employees cannot independently register.
The administrator creates an employee account by entering:

* Full name
* Email address
* Employee ID
* Job title
* Department
* Employment commencement date

Automatically generate the employee's username using their full name without spaces.
Example:

* Full name: John Smith
* Username: JohnSmith

Handle duplicate names using a unique suffix.
The requested initial password convention is also the employee's full name without spaces.
Because this credential is predictable, require a private, expiring, single-use activation token sent to the employee's verified email address before allowing first-time activation.
Require the employee to replace the temporary password during onboarding.
Do not allow access to employee information before the account has been securely activated.
Password management
Employees are allowed one self-service password change, which is used when replacing their initial password.
Subsequent password changes require administrator authorisation.
Provide the following workflow:

1. Employee submits a password reset request.
2. Administrator approves the request.
3. The system issues a secure, expiring password reset link.
4. Employee sets a new password.
5. The new password takes effect immediately.
6. Existing sessions are revoked where appropriate.

Use secure password hashing or an established authentication provider.
Never store plaintext passwords in source code, configuration files, logs or the database.
The administrator must be able to reset access but must not be able to view existing passwords.
Persistent login
Employees should remain signed in across browser sessions on trusted devices.
Provide secure persistent sessions with appropriate expiry, revocation and protection against unauthorised access.
Employees should not need to repeatedly log in during normal daily use.
Discord login
Allow employees to connect their Discord accounts to their existing KidneyMate employee accounts.
Once securely linked, employees can sign in using Discord OAuth2.
Discord login must:

* Only allow previously authorised employees.
* Respect employee account status and permissions.
* Prevent unauthorised account creation.
* Support account unlinking.
* Remain optional.

Employees must still be able to sign in using their normal credentials.
5. Employee onboarding
When an employee activates their account for the first time, display a simple onboarding process.
Personal information
Collect:

* Full legal name
* Preferred name
* Email address
* Phone number
* Date of birth, where required
* Residential address
* Country
* LinkedIn profile URL
* Portfolio URL, if applicable
* Profile photograph, optional
* Preferred time zone

Supporting documents
Allow employees to upload:

* Resume or CV
* Supporting documents requested by the administrator

Only collect identification or other sensitive documents when genuinely required for employment administration.
Initial availability
Allow employees to submit their working availability using the availability scheduling interface.
Submission
Allow employees to review and submit their onboarding information.
Notify the administrator upon submission.
After onboarding, redirect the employee to their dashboard and display any outstanding approvals.
The administrator can review employee information and request corrections where necessary.
6. Admin Portal — Employee management
Build a searchable employee directory with individual employee profiles.
Each employee profile should contain the following sections.
Personal details

* Employee ID
* Full name
* Contact information
* Address
* Profile photograph
* LinkedIn and portfolio links

Employment details

* Job title
* Department
* Employment type
* Commencement date
* End date, if applicable
* Agreed working hours
* Compensation and currency
* Probation period, if applicable
* Employment status

Documents

* Resume
* Offer letter
* Employment agreement
* Contractor agreement, where applicable
* Confidentiality or non-disclosure agreement
* Other employment documents

Workforce information

* Current attendance status
* Approved availability
* Attendance history
* Approved and pending working hours
* Daily work updates
* Assigned tasks
* Outstanding requests

Account management
Allow administrators to:

* Create employees.
* Edit employee information.
* Activate or suspend accounts.
* Approve password reset requests.
* Review linked Discord accounts.
* Archive former employees.

Use simple account and onboarding statuses:

* Invited
* Onboarding
* Active
* Suspended
* Archived

Suspended and archived employees must not be able to sign in or record attendance.
Preserve historical employee records.
Departments
Allow administrators to create and manage simple employee departments.
Initial departments:

* Development
* UX Design
* Customer Experience
* Operations
* Management

Do not introduce a complex organisational hierarchy.
7. Employment documents and offer letters
Private document management
Provide a private document repository for each employee.
Administrators must be able to upload, preview, download and replace employment documents.
Preserve previously issued document versions where necessary.
Employees can only view documents explicitly made available to them.
Store confidential employment documents in private cloud storage.
Do not store employment agreements, compensation information, identification documents or other sensitive HR records in the shared Google Drive work-update folder.
Offer letter generation
Allow administrators to generate professional KidneyMate-branded offer letters directly from the Admin Portal.
Provide a reusable, editable offer letter template with dynamic fields for:

* Employee name
* Employee address
* Job title
* Employment type
* Department
* Commencement date
* Compensation and currency
* Working hours
* Probation period
* Employment conditions
* Authorised signatory
* Company details

The administrator must be able to:

1. Select an employee.
2. Automatically populate their information.
3. Edit the offer letter content.
4. Preview the document.
5. Generate a PDF.
6. Send the offer letter directly to the employee's email.
7. Store the issued PDF against the employee's profile.

Use Resend or an equivalent transactional email provider.
Track offer status using:

* Draft
* Issued
* Accepted
* Declined

Allow employees to view and acknowledge or accept their issued offer letter through the Employee Portal.
Record the exact document version and acceptance timestamp.
Do not represent a basic acceptance workflow as a certified electronic signature service.
Allow the administrator to configure company branding, signatory details and offer letter templates.
8. Employee availability
Replace PDF-based availability submissions with an integrated scheduling interface.
Availability submission
Display a clear Monday–Sunday weekly calendar.
Employees can:

* Select available dates.
* Enter start and end times.
* Add multiple availability windows on the same date.
* Mark dates unavailable.
* Copy availability from the previous week.
* Submit availability for approval.

Example:

* Monday: 09:00–17:00
* Tuesday: 10:00–18:00
* Wednesday: 09:00–12:00 and 13:00–17:00
* Thursday: Unavailable
* Friday: 09:00–17:00

Treat omitted dates as unavailable.
Fortnightly availability
Allow the administrator to request availability for a specific 14-day period.
Employees receive an in-app notification and submit their availability for those dates.
Availability statuses:

* Not submitted
* Pending approval
* Approved
* Rejected
* Changes requested

Employees can request changes to previously submitted availability.
Keep the last approved availability active until the replacement has been approved.
Administrator approval
Provide an availability review interface where the administrator can:

* View employee availability.
* Compare existing and proposed availability.
* Approve submissions.
* Reject submissions.
* Request changes with a reason.

Preserve availability history.
9. Employee dashboard
The employee dashboard should focus on daily work rather than unnecessary analytics.
Display:

* Current date and local time
* Current attendance status
* Today's approved availability
* Scheduled working hours
* Live net working-time counter
* Total recorded break time
* Today's combined working hours
* Assigned and upcoming tasks
* Outstanding work updates
* Notifications

The primary attendance action should change according to the employee's current state.
Clocked off
Display a prominent Clock On button.
Working
Display:

* Start Break
* Clock Off

On break
Display:

* End Break
* Clock Off

Show a live break timer while the employee is on break.
Make the attendance interface particularly easy to use on mobile devices.
10. Attendance and break tracking
Implement a reliable server-side attendance state machine.
The available attendance states are:

* Clocked off
* Working
* On break

Clock On
When an employee clocks on:

1. Retrieve their approved availability.
2. Record the actual server timestamp.
3. Validate the clock-on time against the scheduled start.
4. Start the live working-time counter.
5. Flag any attendance exception.

Clock-on tolerance
The default tolerance is 30 minutes before or after the approved scheduled start time.
Example:
Scheduled start: 09:00.
Acceptable clock-on window: 08:30–09:30 inclusive.
If the employee clocks on outside this range, display a modal requesting an explanation.
Example:
"You are clocking on outside your approved availability. Please provide a reason."
Record the actual clock-on timestamp immediately.
Do not prevent employees from recording actual working time solely because they are outside their approved schedule.
Associate the explanation with the attendance exception and send it to the administrator for review.
If the explanation is not immediately provided, retain the punch and mark the explanation as outstanding.
If no approved availability exists, allow clock-on but flag the record for administrator review.
Start Break
When the employee selects Start Break:

* Record the server timestamp.
* Pause the net working-time counter.
* Start the break timer.
* Change attendance status to On break.

End Break
When the employee selects End Break:

* Record the server timestamp.
* Calculate the break duration.
* Stop the break timer.
* Resume the working-time counter.
* Change attendance status to Working.

Allow multiple breaks during a shift.
Only deduct breaks that were actually recorded.
Clock Off
When an employee clocks off:

1. Record the actual server timestamp.
2. Validate the clock-off time against approved availability.
3. Calculate the gross shift duration.
4. Deduct recorded breaks.
5. Calculate net working duration.
6. Recalculate the employee's combined daily working hours.
7. Evaluate attendance approval rules.
8. Prompt the employee to submit a daily work update.

Clock-off tolerance
The default tolerance is 30 minutes before or after the approved scheduled finish time.
Example:
Scheduled finish: 17:00.
Acceptable clock-off window: 16:30–17:30 inclusive.
Clocking off outside this window requires an explanation and administrator review.
Always retain the actual clock-off timestamp.
Clocking off during a break
Display a confirmation prompt.
If confirmed, end the break and shift using the same server timestamp.
Attendance reliability
The system must:

* Use server-generated timestamps.
* Continue tracking when the browser is closed.
* Continue tracking after the employee signs out.
* Restore active shifts when the employee signs in on another device.
* Prevent multiple simultaneous active shifts.
* Prevent duplicate punches from repeated button presses.
* Handle network retries without creating duplicate records.
* Support multiple completed shifts on the same work date.
* Support overnight shifts.
* Prevent overlapping shifts and impossible timestamp sequences.
* Confirm successful actions only after the server acknowledges them.

The browser timer is a visual representation of server-recorded attendance, not the authoritative timekeeping mechanism.
11. Attendance calculation and approval rules
Create one central attendance rules engine.
All approval thresholds must be configurable through the Admin Portal.
Net working duration
Calculate:
Net working duration = Clock-off time − Clock-on time − Recorded break duration.
When an employee completes multiple shifts on the same work date, combine their net working durations.
Do not count gaps between separate shifts as working time.
Default approval rules
Rule 1 — Clock-on tolerance
Actual clock-on must be within 30 minutes before or after the applicable scheduled start time.
Rule 2 — Clock-off tolerance
Actual clock-off must be within 30 minutes before or after the applicable scheduled finish time.
Rule 3 — Daily duration tolerance
The combined net working duration must be within one hour below or above the employee's total approved scheduled duration.
Example:

* Approved availability: 09:00–17:00
* Scheduled duration: 8 hours
* Acceptable net working duration: 7–9 hours inclusive

Calculate scheduled duration using the combined non-overlapping approved availability windows.
Rule 4 — Absolute daily working-hours range
Retain the existing automatic approval range of 5–10 hours inclusive as an optional configurable rule.
Allow the administrator to enable, disable or change this rule independently.
Rule 5 — Availability coverage
Actual working intervals must fall within approved availability, including the configured boundary tolerances.
Evaluate working intervals separately from breaks.
A break may span a gap between two availability windows.
For multiple availability windows, associate working intervals with the relevant approved windows. Do not incorrectly treat a scheduled gap as working time.
Rule 6 — Record validity
Flag:

* Missing clock-offs
* Unfinished breaks
* Overlapping shifts
* Impossible timestamps
* Duplicate records
* Missing approved availability

Incomplete or invalid records must not be approved until corrected.
Automatic approval
Automatically approve a workday when:

* All shifts are complete.
* The attendance record is valid.
* Clock-on and clock-off rules pass.
* Daily duration tolerance passes.
* The optional absolute working-hours rule passes, if enabled.
* Availability coverage requirements pass.
* No unresolved exceptions exist.

Otherwise, send the record to the administrator's review queue.
Attendance statuses
Use:

* In progress
* Pending review
* Approved
* Rejected
* Incomplete
* Correction requested

Display whether an approved record was approved automatically or manually.
Re-evaluation
Recalculate and re-evaluate the entire workday whenever:

* Another shift is completed.
* Attendance is corrected.
* A break record is corrected.
* Applicable availability changes.

Preserve the original records and all relevant revisions.
Use the latest approved version for official reporting and show unresolved revisions separately.
12. Attendance exceptions and approvals
Create a central Approvals section in the Admin Portal.
Include separate views for attendance exceptions, availability submissions and employee correction requests.
For each attendance exception, display:

* Employee name
* Work date
* Approved availability
* Actual clock-on and clock-off
* Recorded breaks
* Scheduled duration
* Actual net working duration
* Difference from scheduled duration
* Triggered approval rules
* Employee explanation
* Related work update

Allow the administrator to:

* Approve the attendance record.
* Reject the record with a reason.
* Request additional information.
* Request a correction.
* Add an explanation.
* Correct an attendance record with a mandatory reason.

Employees can submit correction requests for forgotten clock-ons, forgotten clock-offs, incorrect breaks and other attendance errors.
Record the original value, corrected value, actor, timestamp and reason.
Never silently overwrite original attendance punches.
Missing or invalid attendance records must be corrected before approval.
Use red status indicators for genuine unresolved exceptions only.
13. Daily work updates
Immediately after clock-off, prompt the employee to submit a daily work update.
The work-update form should contain:

* Summary of completed work
* Tasks worked on
* Supporting attachments
* Relevant links, optional

Support screenshots, images, PDFs and other permitted work-related files.
Employees must be able to submit the update directly through the Employee Portal.
If the employee does not submit it immediately, create an outstanding work-update request and display it on their dashboard.
Do not prevent clock-off because a work update has not yet been submitted.
One update per employee per work date
Create only one daily work-update record per employee per work date.
If an employee works multiple shifts on the same date, reuse their existing work update.
Allow the employee to append information and supporting attachments.
When a workday is approved, ensure that its associated work-update record exists.
Preserve submitted update revisions.
If a submitted update is emptied or deleted, return its status to pending.
Google Drive storage destination
Use the following existing Google Drive folder as the central destination for KidneyMate work updates and their supporting attachments.
Google Drive URL:
https://drive.google.com/drive/folders/1Ym550DVU_PL4gpmGMi9S0035C4MjOaWM?usp=sharing
Google Drive folder ID:
`1Ym550DVU_PL4gpmGMi9S0035C4MjOaWM`
Integrate Google Drive API v3 through a secure, administrator-authorised server-side connection.
Employees must not need individual Google accounts or manual Google Drive uploads.
Folder organisation
Automatically organise submissions using this folder structure:
Work Updates/

* Year/
   * Month/
      * Department/
         * Employee Name and ID/
            * Work Date/
               * Work Update
               * Attachments/

Example:
Work Updates/2026/December/Development/John Smith - EMP001/2026-12-01/
Use the employee's assigned department instead of weekday-based destination routing.
Reuse existing folders and prevent duplicate folder creation.
Submission and synchronisation
When an employee submits a work update:

1. Save the written update and attendance reference in PostgreSQL.
2. Generate a simple, readable work-summary document containing the employee's name, department, work date, recorded hours and completed work.
3. Upload the summary and supporting attachments to the designated Google Drive folder.
4. Store the relevant Google Drive file and folder identifiers in the database.
5. Make the submitted update accessible through the Admin Portal and Employee Portal.

Label recorded hours as pending or approved where applicable.
A work-summary document can be a lightweight text, Markdown or PDF document. Do not introduce a complex document-generation system for daily work updates.
Keep PostgreSQL as the authoritative source for work-update records.
Reliability

* Prevent duplicate files when employees retry submissions.
* Synchronise subsequent edits with the associated Google Drive records.
* Preserve revision history.
* Display upload progress and synchronisation status.
* Temporarily retain failed uploads in secure staging storage.
* Automatically retry failed synchronisations.
* Do not lose submitted work updates if Google Drive is unavailable.
* Keep attendance tracking independent of Google Drive availability.

Administrator work-update management
Allow administrators to:

* View employee work updates.
* Preview and download attachments.
* Filter by employee, department or date.
* View the corresponding attendance record.
* Request additional information.
* Review update history.
* Open the corresponding Google Drive folder.

Use simple statuses:

* Pending
* Submitted
* Changes requested
* Reviewed

Display Google Drive synchronisation status separately.
Google Drive security
Verify the destination folder's permissions before enabling production uploads.
Use the minimum necessary Google Drive permissions.
Do not automatically create publicly accessible files.
Employees should only access their own authorised work-update records through the application.
Do not expose the shared Google Drive root folder to employees if doing so would allow access to other employees' private records.
Do not upload confidential HR documents or sensitive attendance explanations to this folder.
14. Task management
Build a lightweight internal task management feature.
Do not attempt to recreate Jira, Asana or another enterprise project management platform.
Administrator functionality
Allow the administrator to create and assign tasks to individual employees or departments.
Each task should contain:

* Task title
* Description
* Assigned employee
* Priority
* Start date
* Due date
* Supporting links or attachments
* Status

Support these statuses:

* Upcoming
* To do
* In progress
* Blocked
* Submitted for review
* Completed

Allow the administrator to review submitted work, request changes and mark tasks complete.
Employee functionality
Employees can:

* View assigned tasks.
* View upcoming and overdue tasks.
* Update task status.
* Submit completed work.
* Add comments and supporting attachments.
* Link assigned tasks to their daily work updates.

Provide simple list and status-based views.
Avoid unnecessary sprint management, complex task dependencies, Gantt charts and project portfolio management.
15. Employee requests
Provide a simple Requests section for communication between employees and the administrator.
Support the following request types:

* Attendance correction
* Availability change
* Password reset
* Employment document request
* General HR enquiry

Each request should include:

* Request type
* Subject
* Description
* Relevant work date, where applicable
* Requested starting and finishing times, where applicable
* Total claimed working hours, where applicable
* Supporting attachments, optional
* Status

Allow the administrator to respond directly within the application.
Use simple statuses:

* Open
* Awaiting response
* Resolved
* Rejected

Maintain the communication history associated with each request.
16. Time-zone management
Support the following initial time zones:

* Bangladesh — `Asia/Dhaka`
* Melbourne — `Australia/Melbourne`

Set Bangladesh as the initial organisation reporting time zone.
Allow both administrators and employees to select their preferred display time zone.
Store all attendance timestamps in UTC.
Use proper IANA time-zone identifiers and handle Melbourne daylight saving changes automatically.
Clearly distinguish between:

* Organisation reporting time zone
* User-selected display time zone

Availability schedules must display their applicable time zone clearly.
When availability is entered in a selected time zone, convert it consistently for attendance validation.
Determine the work date using the organisation reporting time zone.
Assign overnight shifts to the local work date on which the shift started.
Changing a display time zone must not modify actual recorded timestamps, working durations or historical work dates.
17. Admin dashboard
Create a clean operational overview for managing the workforce.
Display essential metrics:

* Active employees
* Employees currently working
* Employees currently on break
* Pending approvals
* Outstanding work updates
* Pending onboarding
* Overdue tasks

Live attendance table
Display:

* Employee name
* Department
* Current attendance status
* Today's approved availability
* Actual clock-on time
* Current net working duration
* Break duration
* Attendance exception indicator

Flag missing or overdue clock-offs based on configurable rules.
Do not automatically fabricate clock-off timestamps.
Allow administrators to open individual employee records directly.
Action required
Provide a compact section showing outstanding administrative actions:

* Attendance exceptions
* Availability submissions
* Employee requests
* Missing work updates
* Pending onboarding
* Submitted tasks awaiting review

Avoid unnecessary charts and decorative dashboard elements.
18. Workforce reports
Provide simple employee-level and organisation-level reporting.
Daily reports
Display:

* Employee name
* Work date
* Scheduled hours
* Clock-on and clock-off records
* Recorded break duration
* Actual net working hours
* Approved working hours
* Attendance status
* Associated work update
* Supporting Google Drive references

Weekly reports
Use Monday–Sunday reporting weeks.
Display each employee's daily records, weekly approved working hours and associated work updates.
Monthly reports
Allow the administrator to select a month and employee or view the entire team.
Group records by employee and divide the month into Monday–Sunday weeks, clipped to the selected month.
Display:

* Daily working hours
* Weekly approved totals
* Monthly approved totals
* Team totals
* Scheduled hours
* Pending or unresolved hours
* Attendance exceptions
* Daily work updates
* Associated tasks

Only count approved attendance versions in official approved totals.
Display pending, rejected and incomplete records separately.
CSV exports
Provide:

* Monthly employee attendance summary
* Detailed attendance report
* Work-update report

Ensure exported approved totals match the dashboard.
Include work-update references and authorised Google Drive links where appropriate.
Historical attendance import
Provide a simple administrator-only CSV import feature for records exported from the existing Discord timesheet bot.
Support:

* CSV upload
* Import preview
* Column mapping where necessary
* Employee matching
* Duplicate detection
* Record validation
* Preservation of supported approval statuses
* Original source references

Do not send historical attendance reminders or generate unnecessary work-update notifications for imported records.
19. Notifications and integrations
In-app notifications
Use one central notification system.
Notify employees about:

* Availability requests and decisions
* Attendance exceptions
* Correction requests
* Outstanding work updates
* New task assignments
* Task deadlines
* HR request responses
* Employment documents

Notify administrators about:

* Completed onboarding
* Availability submissions
* Attendance exceptions
* Employee requests
* Missing clock-offs
* Outstanding work updates
* Submitted tasks

Avoid duplicate or excessive notifications.
Email integration
Use Resend or an equivalent email provider for important transactional messages.
Initial email use cases:

* Employee account activation
* Password reset
* Offer letter issuance
* Important employment communications

Allow the administrator to configure reusable email templates.
Discord integration
Use Discord as an optional communication and authentication channel.
Support:

* Employee Discord account linking
* Discord OAuth2 login
* Task assignment notifications
* Availability reminders
* Attendance exception notifications
* Outstanding work-update reminders

Allow administrators to configure notification channels.
Remove the previous Wednesday Dev and Thursday UX work-update routing.
All work updates must be stored through the new application and Google Drive workflow.
Discord notifications should contain minimal information and an appropriate link back to the application.
Never publish confidential employee information, compensation details, HR documents or private attendance explanations in Discord channels.
If Discord becomes unavailable, the application must continue operating normally.
20. System settings
Provide one central administrator settings area.
Organisation settings

* Organisation name
* Logo and branding
* Company details
* Authorised signatory
* Departments
* Reporting time zone

Attendance settings

* Clock-on tolerance
* Clock-off tolerance
* Daily working-duration tolerance
* Optional minimum automatic approval hours
* Optional maximum automatic approval hours
* Missing clock-off threshold
* Availability approval configuration

Integrations

* Google Drive connection
* Google Drive destination folder URL
* Google Drive connection test
* Google Drive synchronisation status
* Failed upload retries
* Resend email configuration
* Discord configuration

Templates

* Offer letter template
* Account activation email
* Employment communication templates

Settings must be persisted in the database.
Do not require source-code changes for normal administrative configuration.
Record important changes in the audit history.
21. UI and UX design requirements
Design KidneyMate as a premium, minimalistic internal SaaS platform.
The application must feel professionally designed, consistent and easy to navigate.
Visual direction
Use:

* Clean neutral backgrounds
* Restrained KidneyMate brand colours
* Professional typography
* Subtle borders
* Consistent spacing
* Compact data tables
* Clear action buttons
* Accessible contrast
* Purposeful status indicators
* Responsive layouts

Avoid:

* Excessive gradients
* Glassmorphism
* Decorative illustrations
* Oversized dashboard cards
* Excessive rounded containers
* Unnecessary animations
* Repetitive page descriptions
* Complicated navigation
* Excessive analytics

Use the existing KidneyMate branding if available in the repository.
Otherwise, establish a restrained, configurable visual identity without inventing a new permanent company logo.
Admin Portal navigation
Use a collapsible desktop sidebar with responsive mobile navigation.
Structure:

* Overview
* Employees
* Attendance
* Availability
* Approvals
* Work Updates
* Tasks
* Requests
* Reports
* Settings

Place employment documents and offer letters within employee profiles rather than creating unnecessary standalone navigation sections.
Display the administrator profile, notifications and time-zone selector in the application header.
Employee Portal navigation
Structure:

* Home
* Attendance
* Availability
* Tasks
* Work Updates
* Requests
* Profile

On mobile, prioritise easy access to the attendance dashboard and its primary controls.
Interaction quality
Every interface should include appropriate:

* Loading states
* Empty states
* Saving indicators
* Validation messages
* Confirmation dialogs
* Error recovery
* Success feedback

Do not display success before the backend confirms an operation.
Use accessible, keyboard-friendly components.
Maintain consistency across both portals.
22. Database, security and data integrity
Design a normalised database schema based on the functional requirements.
Do not create unnecessary tables, services or abstractions simply to accommodate hypothetical future features.
Use appropriate:

* Primary and foreign keys
* Database constraints
* Unique identifiers
* Indexes
* Transactions
* Role-based access controls
* Revision tracking
* Audit records

Enforce database-level protection against duplicate active shifts and duplicate daily work-update records.
Security requirements
Implement:

* Secure authentication
* Secure password hashing where applicable
* Server-side authorisation
* Private document storage
* HTTPS
* Secure session handling
* Input validation
* Rate limiting
* Safe file-upload validation
* CSRF protection where applicable
* Protection against SQL injection and cross-site scripting
* Secure handling of integration credentials
* Appropriate database backups

Do not store secrets in the Git repository or expose them to frontend clients.
Do not use browser local storage as the authoritative database.
Prevent employees from manipulating attendance timestamps or approval statuses through direct API requests.
Audit history
Record important actions, including:

* Employee account changes
* Availability decisions
* Attendance punches
* Attendance corrections
* Manual approvals
* Employment document changes
* Offer letter issuance
* Password reset authorisation
* Work-update revisions
* Attendance rule changes

Include the actor, timestamp and relevant changes.
Prevent ordinary application users from modifying audit records.
Keep sensitive personal information out of application logs.
23. Cloud hosting and deployment
Deploy the application to managed cloud infrastructure.
The system must:

* Remain available when the administrator's computer is switched off.
* Support simultaneous access from multiple employees.
* Persist records across deployments.
* Support separate administrator and employee URLs.
* Use HTTPS.
* Support private file storage.
* Support background processing or scheduled jobs for reminders and upload retries.
* Provide a practical backup and recovery process.

Prefer the lowest-cost infrastructure appropriate for a small commercial startup.
Before provisioning infrastructure, document:

* Hosting provider
* Database provider
* Storage allowances
* Email allowances
* Background job limitations
* Commercial-use restrictions
* Backup and recovery limitations
* Expected monthly operating costs

Use free tiers where appropriate, but do not compromise data security or reliability simply to avoid a small hosting cost.
Do not activate paid services without approval.
Provide an `.env.example` file containing required environment variable names without actual production credentials.
Document the administrator-authorised Google Drive connection, Discord application configuration, Resend configuration and custom domain setup.
24. Acceptance criteria
Implement automated tests for critical functionality and manually verify the complete user experience.
Authentication and HR

* Administrator can create an employee account.
* Employee can securely activate the account.
* Initial password replacement works.
* Further password changes require administrator approval.
* Persistent login works.
* Unauthorised employees cannot access administrative functionality or another employee's records.
* Employee onboarding persists correctly.
* Administrator can generate and email an offer letter.
* Issued documents remain privately accessible to authorised users.

Availability

* Employee can submit a 14-day availability schedule.
* Multiple daily availability windows work correctly.
* Administrator can approve or reject submissions.
* Pending changes do not replace existing approved availability.

Attendance

* Clock On at 09:00, Start Break at 12:00, End Break at 13:00 and Clock Off at 17:00 results in seven net working hours and one hour of breaks.
* Closing the browser does not interrupt an active shift.
* Signing in on another device restores the same shift.
* Duplicate taps do not create duplicate punches.
* Clock-on between 08:30 and 09:30 satisfies the default tolerance for a 09:00 scheduled start.
* Clock-on at 09:31 triggers an explanation request.
* Clock-off between 16:30 and 17:30 satisfies the default tolerance for a 17:00 scheduled finish.
* An eight-hour scheduled day accepts seven to nine net hours under the daily duration tolerance.
* Exactly five and ten hours satisfy the optional absolute approval rule when enabled.
* A minute outside either absolute limit triggers review when that rule is enabled.
* Missing approved availability triggers an exception.
* Missing clock-offs cannot be approved until corrected.
* Multiple shifts are combined correctly.
* Additional shifts and corrections trigger daily re-evaluation.
* Clocking off during a break closes both records correctly.
* Overnight shifts and Melbourne daylight saving transitions are handled correctly.

Work updates and Google Drive

* Clock-off prompts the employee to submit a work update.
* Multiple shifts on the same date reuse one work-update record.
* Written updates persist in the database.
* Work summaries and supporting attachments upload to the designated Google Drive folder.
* Folder organisation follows the employee, department and work date.
* Repeated submissions do not create duplicate records or files.
* Failed Google Drive uploads can be retried.
* Google Drive outages do not interrupt attendance.
* Employees cannot access another employee's restricted files.
* Deleted or emptied work updates return to pending.

Tasks and requests

* Administrator can assign tasks.
* Employees can update and submit assigned tasks.
* Administrator can review completed work.
* Employees can submit HR and attendance requests.
* Administrators can respond to those requests.

Reports and integrations

* Daily, weekly and monthly approved totals are accurate.
* CSV exports match dashboard totals.
* Pending and rejected hours are excluded from approved totals.
* Historical CSV imports detect duplicate records.
* Discord login only works for authorised employee accounts.
* Discord outages do not interrupt core application functionality.

Do not consider a feature complete until its backend functionality and permission checks have been verified.
25. Implementation strategy
Act as a senior full-stack engineer, product designer and cloud architect.
Start by inspecting the current repository.
Identify existing components, dependencies, branding and integrations before creating new ones.
If the repository is empty, initialise an appropriate full-stack project.
Implement the application in the following order.
Phase 1 — Foundation

* Project structure
* Database architecture
* Authentication and authorisation
* Shared design system
* Admin and employee portal layouts

Phase 2 — HR management

* Employee accounts
* Employee onboarding
* Employee directory and profiles
* Private document storage
* Offer letter generation and email delivery

Phase 3 — Availability and attendance

* Availability submission and approvals
* Attendance state machine
* Persistent timers
* Break tracking
* Approval rules
* Attendance exceptions and corrections

Phase 4 — Workforce operations

* Daily work updates
* Google Drive integration
* Task management
* Employee requests
* Notifications

Phase 5 — Reporting and deployment

* Admin dashboard
* Workforce reports
* CSV exports and historical imports
* Discord integration
* Security testing
* Cloud deployment
* Production documentation

Development principles

* Prioritise working core functionality before visual enhancements.
* Do not overengineer the system.
* Use reusable components.
* Avoid unnecessary dependencies and paid services.
* Use established libraries for security-critical functionality.
* Maintain a single source of truth for business data.
* Do not replace functional backend requirements with mock data.
* Do not leave non-functional buttons or placeholder pages.
* Do not invent production credentials.
* Document technical assumptions and important architectural decisions.
* Maintain a concise implementation checklist.
* Test each functional module before moving to the next phase.
* Preserve existing working functionality when modifying the repository.

Where third-party credentials or deployment permissions are unavailable, complete the relevant implementation, provide configuration instructions and clearly mark the integration as awaiting configuration.
Do not falsely claim that an integration or deployment has been verified.
Required documentation
Provide concise documentation covering:

* Local development setup
* Database migrations
* Administrator setup
* Employee account creation
* Environment variables
* Google Drive configuration
* Resend configuration
* Discord configuration
* Cloud deployment and custom domains
* Backup and recovery
* Known limitations
* Acceptance test results

Final deliverable
Deliver a secure, minimalistic, fully functional KidneyMate HR & Workforce Management Platform with:

* Separate Admin and Employee portals
* Shared cloud backend
* Employee onboarding and HR records
* Offer letter generation and email delivery
* Availability management
* Live attendance and break tracking
* Automated attendance validation
* Administrator approvals
* Daily work updates with Google Drive storage
* Task management
* Employee requests
* Workforce reports
* Optional Discord login and notifications

The final application should be practical for KidneyMate's current small team while remaining maintainable and extensible as the company grows.
Do not introduce payroll, recruitment management, performance appraisals, biometric attendance, GPS monitoring, employee surveillance or other enterprise HR functionality unless explicitly requested.

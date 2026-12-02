import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocumentList } from "@/components/documents/document-list";
import { UploadDialog } from "@/components/documents/upload-dialog";
import { removeDiscordLink } from "@/lib/discord/actions";
import { AccountPanel } from "@/components/employees/account-panel";
import { ChangeEmailForm } from "@/components/employees/change-email-form";
import { BankDetailsPanel } from "@/components/employees/bank-details-panel";
import { ContractorDetails } from "@/components/employees/contractor-details";
import { PaymentHistory } from "@/components/finance/payment-history";
import { PeriodPicker } from "@/components/finance/period-picker";
import { StatementView } from "@/components/finance/statement-view";
import { ServiceFeeTerms } from "@/components/finance/service-fee-terms";
import { AvatarUpload } from "@/components/employees/avatar-upload";
import { EmploymentDetailsForm } from "@/components/employees/employment-details-form";
import { terms } from "@/lib/terms";
import { AccessRegister } from "@/components/compliance/access-register";
import { Checklist } from "@/components/compliance/checklist";
import { IpRegister } from "@/components/compliance/ip-register";
import { loadAccessRegister, loadChecklist, loadIpRegister } from "@/lib/compliance/queries";
import { OfferList } from "@/components/offers/offer-list";
import { OnboardingReview } from "@/components/employees/onboarding-review";
import { PersonalDetailsForm } from "@/components/employees/personal-details-form";
import { StatusBadge } from "@/components/employees/status-badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate } from "@/components/documents/format";
import { listDocuments } from "@/lib/documents/queries";
import { TRACKING_ONLY } from "@/lib/compliance/types";
import { requireAdmin } from "@/lib/auth/guards";
import { changeEmployeeEmail, resendActivation, sendPasswordReset, setAccountStatus } from "@/lib/employees/account-actions";
import { updateContractorDetails, updateEmploymentDetails, updatePersonalDetailsAsAdmin } from "@/lib/employees/actions";
import { getEmployeeProfile } from "@/lib/employees/queries";
import { decideBankChange, revealBankDetails } from "@/lib/finance/bank-actions";
import { createFeeTerms, setMonthTarget } from "@/lib/finance/fee-actions";
import { createOfferDraft, deleteOfferDraft, generateSignedCopy } from "@/lib/offers/actions";
import { listOffersWith } from "@/lib/offers/queries";
import { requestOnboardingCorrections } from "@/lib/onboarding/actions";
import { fromDraft } from "@/lib/onboarding/schema";
import { HISTORY_SELECT, toHistory } from "@/lib/finance/payments";
import { MONTH_RE, getStatement, recentMonths } from "@/lib/finance/statement";
import { getReportingTz } from "@/lib/settings/reporting-tz";
import { workDateFor } from "@/lib/time/work-date";
import { createServerSupabase } from "@/lib/supabase/server";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const employee = await getEmployeeProfile((await params).id);
  return { title: employee?.fullName ?? "Employee not found" };
}

const TABS = ["personal", "employment", "fees", "finance", "documents", "offers", "compliance", "account", "onboarding"] as const;
type Tab = (typeof TABS)[number];

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const str = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));

export default async function EmployeeProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[]; month?: string | string[]; notice?: string | string[] }>;
}) {
  const admin = await requireAdmin();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const employee = await getEmployeeProfile(id);
  if (!employee) notFound();

  const supabase = await createServerSupabase();
  const { data: depts, error: deptError } = await supabase
    .from("departments")
    .select("id, name, archived_at")
    .order("name");
  if (deptError) throw new Error(`Could not load departments: ${deptError.message}`);
  // The current department stays selectable even after it has been archived.
  const departments = depts
    .filter((d) => !d.archived_at || d.id === employee.department_id)
    .map((d) => ({ id: d.id, name: d.name, archived: !!d.archived_at }));

  const contractor = employee.engagement_type === "contractor";
  const bank = contractor ? (await supabase.rpc("bank_details_masked", { p_employee: employee.id })).data?.[0] : undefined;
  const documents = await listDocuments(employee.id);
  const offers = await listOffersWith(supabase, employee.id);
  const fees = contractor ? await loadFees(supabase, employee.id) : null;
  const [checklist, ipRows, accessRows] = contractor
    ? await Promise.all([loadChecklist(employee.id, true), loadIpRegister(employee.id), loadAccessRegister(employee.id, true)])
    : [[], [], []];

  const requested = first(query.tab);
  const onboarding = employee.status === "onboarding";
  const tab: Tab =
    TABS.includes(requested as Tab) && (requested !== "onboarding" || onboarding) && (!["fees", "finance", "compliance"].includes(requested ?? "") || contractor)
      ? (requested as Tab)
      : onboarding
        ? "onboarding"
        : "personal";

  const financeMonths = recentMonths(workDateFor(new Date(), await getReportingTz()).slice(0, 7));
  const askedMonth = first(query.month);
  const financeMonth = askedMonth && MONTH_RE.test(askedMonth) && askedMonth <= financeMonths[0]! ? askedMonth : financeMonths[0]!;
  const statement = contractor && tab === "finance" ? await getStatement(employee.id, financeMonth) : null;
  // Admins read the whole history, including after offboarding (nothing is ever deleted).
  const history =
    contractor && tab === "finance"
      ? toHistory((await supabase.from("invoices").select(HISTORY_SELECT).eq("employee_id", employee.id).neq("status", "draft").order("period_start", { ascending: false })).data ?? [])
      : [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Link href="/employees" className="w-fit text-sm text-muted-foreground hover:text-foreground">
          People
        </Link>
        <AvatarUpload employeeId={employee.id} name={employee.fullName} avatarPath={employee.avatar_path} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-xl font-semibold tracking-tight">{employee.fullName}</h1>
          <StatusBadge status={employee.status} />
        </div>
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <div className="flex gap-1">
            <dt>Username</dt>
            <dd className="font-medium text-foreground">{employee.username}</dd>
          </div>
          <div className="flex gap-1">
            <dt>{terms(employee.engagement_type).person} ID</dt>
            <dd className="font-mono font-medium text-foreground">{employee.employee_code}</dd>
          </div>
          {employee.email ? (
            <div className="flex gap-1">
              <dt className="sr-only">Email</dt>
              <dd>{employee.email}</dd>
            </div>
          ) : null}
        </dl>
      </div>

      <Tabs defaultValue={tab}>
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="personal">Personal</TabsTrigger>
          <TabsTrigger value="employment">{terms(employee.engagement_type).engagement}</TabsTrigger>
          {contractor ? <TabsTrigger value="fees">Service fees</TabsTrigger> : null}
          {contractor ? <TabsTrigger value="finance">Finance</TabsTrigger> : null}
          <TabsTrigger value="documents">Documents</TabsTrigger>
          <TabsTrigger value="offers">{terms(employee.engagement_type).offerPlural}</TabsTrigger>
          {contractor ? <TabsTrigger value="compliance">Compliance</TabsTrigger> : null}
          <TabsTrigger value="account">Account</TabsTrigger>
          {onboarding ? <TabsTrigger value="onboarding">Onboarding</TabsTrigger> : null}
        </TabsList>
        <TabsContent value="personal" className="pt-2">
          <PersonalDetailsForm
            action={updatePersonalDetailsAsAdmin.bind(null, employee.id)}
            values={{
              preferredName: str(employee.preferred_name),
              phone: str(employee.phone),
              dateOfBirth: str(employee.date_of_birth),
              addressLine1: str(employee.address_line1),
              addressLine2: str(employee.address_line2),
              city: str(employee.city),
              stateRegion: str(employee.state_region),
              postcode: str(employee.postcode),
              country: str(employee.country),
              linkedinUrl: str(employee.linkedin_url),
              portfolioUrl: str(employee.portfolio_url),
            }}
          />
        </TabsContent>
        <TabsContent value="employment" className="flex flex-col gap-6 pt-2">
          <EmploymentDetailsForm
            action={updateEmploymentDetails.bind(null, employee.id)}
            departments={departments}
            values={{
              jobTitle: employee.job_title,
              departmentId: employee.department_id,
              employmentType: str(employee.employment_type),
              engagementType: employee.engagement_type,
              startDate: employee.start_date,
              endDate: str(employee.end_date),
              weeklyHours: str(employee.weekly_hours),
              compensationAmount: str(employee.compensation_amount),
              compensationCurrency: employee.compensation_currency,
              compensationPeriod: str(employee.compensation_period),
              probationMonths: str(employee.probation_months),
            }}
          />
          {contractor ? (
            <>
              <ContractorDetails
                action={updateContractorDetails.bind(null, employee.id)}
                values={{
                  legalName: str(employee.legal_name),
                  taxResidency: str(employee.tax_residency),
                  businessStatus: str(employee.business_status),
                  businessName: str(employee.business_name),
                  taxIdentifiers: Object.entries((employee.tax_identifiers ?? {}) as Record<string, string>)
                    .map(([k, v]) => `${k}: ${v}`)
                    .join("\n"),
                  serviceTitle: str(employee.service_title),
                  serviceScope: str(employee.service_scope),
                  agreementReference: str(employee.agreement_reference),
                  preferredPaymentMethod: str(employee.preferred_payment_method),
                }}
              />
              <BankDetailsPanel
                employeeId={employee.id}
                summary={{
                  last4: bank?.last4 ?? null,
                  approvedOn: bank?.approved_at ? formatDate(bank.approved_at, admin.displayTz) : null,
                  pendingId: bank?.pending_id ?? null,
                  pendingLast4: bank?.pending_last4 ?? null,
                }}
                decide={decideBankChange}
                reveal={revealBankDetails}
              />
            </>
          ) : null}
        </TabsContent>
        {statement ? (
          <TabsContent value="finance" className="flex flex-col gap-3 pt-2">
            <PeriodPicker months={[...new Set([...financeMonths, financeMonth])]} value={financeMonth} tab="finance" />
            <StatementView data={statement} />
            <h2 className="text-sm font-medium">Invoices and payments</h2>
            <PaymentHistory invoices={history} mode="admin" />
          </TabsContent>
        ) : null}
        {fees ? (
          <TabsContent value="fees" className="pt-2">
            <ServiceFeeTerms
              employeeId={employee.id}
              rows={fees.terms.map(({ creator, created_at, agreement_id, ...t }) => ({
                ...t,
                agreementLabel: ((o) => (o ? offerLabel(o, admin.displayTz) : null))(offers.find((o) => o.id === agreement_id)),
                createdBy: creator?.full_name ?? "—",
                createdOn: formatDate(created_at, admin.displayTz),
              }))}
              monthTargets={fees.targets.map(({ creator, ...t }) => ({ ...t, createdBy: creator?.full_name ?? "—" }))}
              agreements={offers.map((o) => ({ id: o.id, label: offerLabel(o, admin.displayTz) }))}
              createAction={createFeeTerms}
              setTargetAction={setMonthTarget}
            />
          </TabsContent>
        ) : null}
        <TabsContent value="documents" className="flex max-w-3xl flex-col gap-4 pt-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-medium">Documents</h2>
            <UploadDialog employeeId={employee.id} triggerLabel="Upload document" />
          </div>
          <DocumentList documents={documents} mode="admin" employeeId={employee.id} displayTz={admin.displayTz} />
        </TabsContent>
        <TabsContent value="offers" className="max-w-3xl pt-2">
          <OfferList
            employeeId={employee.id}
            offers={offers}
            displayTz={admin.displayTz}
            createAction={createOfferDraft}
            generateCopyAction={generateSignedCopy}
            deleteDraftAction={deleteOfferDraft}
            heading={terms(employee.engagement_type).offerPlural}
            defaultType={employee.engagement_type === "contractor" ? "independent_contractor_agreement" : "offer_letter"}
          />
        </TabsContent>
        {contractor ? (
          <TabsContent value="compliance" className="flex max-w-3xl flex-col gap-6 pt-2">
            <p role="note" className="text-sm text-muted-foreground">{TRACKING_ONLY}</p>
            <section aria-labelledby="c-check" className="grid gap-2">
              <h2 id="c-check" className="text-sm font-medium">Checklist</h2>
              <Checklist employeeId={employee.id} rows={checklist} mode="admin" />
            </section>
            <section aria-labelledby="c-ip" className="grid gap-2">
              <h2 id="c-ip" className="text-sm font-medium">IP contribution register</h2>
              <IpRegister employeeId={employee.id} rows={ipRows} mode="admin" />
            </section>
            <section aria-labelledby="c-access" className="grid gap-2">
              <h2 id="c-access" className="text-sm font-medium">Access register</h2>
              <AccessRegister employeeId={employee.id} rows={accessRows} mode="admin" />
            </section>
          </TabsContent>
        ) : null}
        <TabsContent value="account" className="pt-2">
          <AccountPanel
            // Remount when the status changes so a stale link or error doesn't linger.
            key={employee.status}
            employeeId={employee.id}
            name={employee.fullName}
            status={employee.status}
            statusBeforeSuspension={employee.statusBeforeSuspension}
            onboardingSubmitted={!!employee.onboarding_submitted_at}
            discordLinked={employee.discordLinked}
            setStatusAction={setAccountStatus}
            removeDiscordAction={removeDiscordLink}
            resendActivationAction={resendActivation}
            sendPasswordResetAction={sendPasswordReset}
          />
          <div className="mt-6">
            <ChangeEmailForm employeeId={employee.id} email={employee.email} action={changeEmployeeEmail} />
          </div>
        </TabsContent>
        {onboarding ? (
          <TabsContent value="onboarding" className="pt-2">
            <OnboardingReview
              key={employee.onboarding_submitted_at ?? "open"}
              employeeId={employee.id}
              name={employee.fullName}
              submittedOn={
                employee.onboarding_submitted_at ? formatDate(employee.onboarding_submitted_at, admin.displayTz) : null
              }
              correctionNote={employee.onboarding_correction_note}
              details={
                employee.onboarding_submitted_at
                  ? {
                      preferredName: str(employee.preferred_name),
                      phone: str(employee.phone),
                      dateOfBirth: str(employee.date_of_birth),
                      addressLine1: str(employee.address_line1),
                      addressLine2: str(employee.address_line2),
                      city: str(employee.city),
                      stateRegion: str(employee.state_region),
                      postcode: str(employee.postcode),
                      country: str(employee.country),
                      linkedinUrl: str(employee.linkedin_url),
                      portfolioUrl: str(employee.portfolio_url),
                    }
                  : fromDraft(employee.onboarding_draft)
              }
              setStatusAction={setAccountStatus}
              requestCorrectionsAction={requestOnboardingCorrections}
            >
              <DocumentList documents={documents} mode="admin" employeeId={employee.id} displayTz={admin.displayTz} />
            </OnboardingReview>
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}

const offerLabel = (o: { createdAt: string; status: string }, tz: string) => `Agreement of ${formatDate(o.createdAt, tz)} (${o.status})`;

// Numerics are selected as text so money never passes through a float.
async function loadFees(supabase: Awaited<ReturnType<typeof createServerSupabase>>, employeeId: string) {
  const [terms, targets] = await Promise.all([
    supabase
      .from("service_fee_terms")
      .select(
        "id, effective_from, method, monthly_fee::text, hourly_rate::text, currency, weekly_target_hours::text, monthly_target_hours::text, target_basis, additional_hours_policy, additional_rate::text, reimbursements_allowed, payment_terms_days, reason, agreement_id, created_at, creator:app_users!created_by(full_name)",
      )
      .eq("employee_id", employeeId)
      .order("effective_from", { ascending: false }),
    supabase
      .from("service_month_targets")
      .select("month, target_hours::text, reason, creator:app_users!created_by(full_name)")
      .eq("employee_id", employeeId)
      .order("month", { ascending: false }),
  ]);
  if (terms.error) throw new Error(`Could not load service fee terms: ${terms.error.message}`);
  if (targets.error) throw new Error(`Could not load month targets: ${targets.error.message}`);
  return { terms: terms.data, targets: targets.data };
}

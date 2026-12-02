import type { Metadata } from "next";
import { AttendanceRulesForm } from "@/components/settings/attendance-rules-form";
import { parseAttendanceRules } from "@/lib/attendance/rules-config";
import { updateAttendanceRules } from "@/lib/attendance/rules-actions";
import { DepartmentsTable } from "@/components/settings/departments-table";
import { IntegrationsTab } from "@/components/settings/integrations-tab";
import { LegalEntityForm } from "@/components/settings/legal-entity-form";
import { LogoUpload } from "@/components/settings/logo-upload";
import { OrganisationForm } from "@/components/settings/organisation-form";
import { Assessments } from "@/components/compliance/assessments";
import { loadAssessments } from "@/lib/compliance/queries";
import { TemplatesTab, type EmailTemplateView } from "@/components/settings/templates-tab";
import { RetentionSection } from "@/components/settings/retention-section";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { clearDiscordWebhook, saveDiscordWebhook, sendDiscordTest } from "@/lib/discord/channel-actions";
import { configuredPurposes } from "@/lib/discord/webhooks";
import { connectionStatus } from "@/lib/drive/connect";
import { requireAdmin } from "@/lib/auth/guards";
import { DEFAULT_EMAIL_TEMPLATES, EMAIL_TEMPLATE_FIELDS, type EmailTemplateKey } from "@/lib/email/templates";
import { isEmailConfigured } from "@/lib/email/send";
import {
  createDepartment,
  renameDepartment,
  setDepartmentArchived,
  updateLegalEntity,
  updateOrganisation,
} from "@/lib/settings/actions";
import { resetEmailTemplate, sendTestEmail, updateEmailTemplate } from "@/lib/settings/template-actions";
import { OFFER_MERGE_FIELDS } from "@/lib/offers/merge-values";
import { previewOffer, saveOfferTemplate, setDefaultOfferTemplate } from "@/lib/offers/actions";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Settings" };

const TEMPLATE_META: Record<EmailTemplateKey, { title: string; description: string }> = {
  account_activation: { title: "Account activation", description: "Sent when a new employee account is created." },
  password_reset: { title: "Password reset", description: "Sent with an admin-issued password reset link." },
  offer_letter_issued: { title: "Offer issued", description: "Sent when an offer letter is issued to an employee." },
  agreement_issued: { title: "Agreement issued", description: "Sent when a contractor agreement or other agreement is issued." },
};

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; drive?: string }>;
}) {
  await requireAdmin();
  const { tab, drive } = await searchParams;
  const driveStatus = await connectionStatus().catch(() => ({ configured: false, connected: false, folderId: "", restricted: {} }));
  const supabase = await createServerSupabase();
  const [org, depts, templateRows, offerRows, blockers] = await Promise.all([
    supabase.from("org_settings").select("*").maybeSingle(),
    supabase.from("departments").select("id, name, archived_at").order("name"),
    supabase.from("email_templates").select("key, subject, body_md"),
    supabase.from("offer_letter_templates").select("id, name, body_md, is_default, agreement_type").order("name"),
    supabase.rpc("entity_issue_blockers"),
  ]);
  const stored = new Map((templateRows.data ?? []).map((r) => [r.key, r]));
  const templates: EmailTemplateView[] = (Object.keys(TEMPLATE_META) as EmailTemplateKey[]).map((key) => ({
    key,
    ...TEMPLATE_META[key],
    subject: stored.get(key)?.subject ?? DEFAULT_EMAIL_TEMPLATES[key].subject,
    bodyMd: stored.get(key)?.body_md ?? DEFAULT_EMAIL_TEMPLATES[key].body_md,
    fields: EMAIL_TEMPLATE_FIELDS[key],
  }));

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
      <Tabs defaultValue={["departments", "templates", "integrations", "attendance", "legal-entity", "compliance", "retention"].includes(tab ?? "") ? tab : "organisation"}>
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="organisation">Organisation</TabsTrigger>
          <TabsTrigger value="departments">Departments</TabsTrigger>
          <TabsTrigger value="templates">Templates</TabsTrigger>
          <TabsTrigger value="integrations">Integrations</TabsTrigger>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="legal-entity">Legal entity &amp; billing</TabsTrigger>
          <TabsTrigger value="compliance">Compliance</TabsTrigger>
          <TabsTrigger value="retention">Retention</TabsTrigger>
        </TabsList>
        <TabsContent value="organisation" className="pt-2">
          {org.error || !org.data ? (
            <p role="alert" className="text-sm text-destructive">
              Couldn&apos;t load organisation details. Refresh to try again.
            </p>
          ) : (
            <div className="flex flex-col gap-4">
            <LogoUpload logoPath={org.data.logo_path} />
            <OrganisationForm
              action={updateOrganisation}
              values={{
                orgName: org.data.org_name,
                legalName: org.data.legal_name ?? "",
                abn: org.data.abn ?? "",
                companyAddress: org.data.company_address ?? "",
                companyEmail: org.data.company_email ?? "",
                companyPhone: org.data.company_phone ?? "",
                website: org.data.website ?? "",
                signatoryName: org.data.signatory_name ?? "",
                signatoryTitle: org.data.signatory_title ?? "",
                brandAccent: org.data.brand_accent,
                reportingTz: org.data.reporting_tz,
              }}
            />
            </div>
          )}
        </TabsContent>
        <TabsContent value="departments" className="pt-2">
          {depts.error ? (
            <p role="alert" className="text-sm text-destructive">
              Couldn&apos;t load departments. Refresh to try again.
            </p>
          ) : (
            <DepartmentsTable
              departments={(depts.data ?? []).map((d) => ({
                id: d.id,
                name: d.name,
                archivedAt: d.archived_at,
              }))}
              createAction={createDepartment}
              renameAction={renameDepartment}
              archiveAction={setDepartmentArchived}
            />
          )}
        </TabsContent>
        <TabsContent value="templates" className="pt-2">
          {templateRows.error || offerRows.error ? (
            <p role="alert" className="text-sm text-destructive">
              Couldn&apos;t load templates. Refresh to try again.
            </p>
          ) : (
            <TemplatesTab
              templates={templates}
              updateAction={updateEmailTemplate}
              resetAction={resetEmailTemplate}
              offer={{
                templates: (offerRows.data ?? []).map((r) => ({ id: r.id, name: r.name, bodyMd: r.body_md, isDefault: r.is_default, agreementType: r.agreement_type })),
                fields: OFFER_MERGE_FIELDS,
                saveAction: saveOfferTemplate,
                setDefaultAction: setDefaultOfferTemplate,
                previewAction: previewOffer,
              }}
            />
          )}
        </TabsContent>
        <TabsContent value="integrations" className="pt-2">
          <IntegrationsTab
            emailConfigured={isEmailConfigured()}
            sendTestAction={sendTestEmail}
            discord={{ configured: await configuredPurposes(), saveAction: saveDiscordWebhook, clearAction: clearDiscordWebhook, testAction: sendDiscordTest }}
            drive={{
              ...driveStatus,
              notice:
                drive === "connected"
                  ? "Google Drive connected."
                  : drive === "no_refresh_token"
                    ? "Google did not return a refresh token. Remove the app's access in your Google account and connect again."
                    : drive === "error"
                      ? "Google Drive could not be connected."
                      : undefined,
            }}
          />
        </TabsContent>
        <TabsContent value="legal-entity" className="pt-2">
          {org.data ? (
            <LegalEntityForm
              action={updateLegalEntity}
              blockers={blockers.data ?? []}
              values={{
                legalName: org.data.legal_name ?? "",
                abn: org.data.abn ?? "",
                acn: org.data.acn ?? "",
                companyAddress: org.data.company_address ?? "",
                registeredCountry: org.data.registered_country ?? "",
                signatoryName: org.data.signatory_name ?? "",
                signatoryTitle: org.data.signatory_title ?? "",
                gstStatus: org.data.gst_status,
                billingEmail: org.data.billing_email ?? "",
                reportingCurrency: org.data.reporting_currency,
                defaultPaymentTermsDays: String(org.data.default_payment_terms_days),
                invoiceNumberPattern: org.data.invoice_number_pattern,
                invoiceRequestOpensDaysBefore: String(org.data.invoice_request_opens_days_before),
              }}
            />
          ) : (
            <p role="alert" className="text-sm text-destructive">Couldn&apos;t load legal entity details. Refresh to try again.</p>
          )}
        </TabsContent>
        <TabsContent value="compliance" className="pt-2">
          <Assessments rows={await loadAssessments()} />
        </TabsContent>
        <TabsContent value="retention" className="pt-2">
          <RetentionSection />
        </TabsContent>
        <TabsContent value="attendance" className="pt-2">
          <AttendanceRulesForm values={parseAttendanceRules(org.data?.attendance_rules)} action={updateAttendanceRules} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

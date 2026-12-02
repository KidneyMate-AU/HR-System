import type { Metadata } from "next";
import { DocumentList } from "@/components/documents/document-list";
import { PaymentDetails } from "@/components/employees/bank-details-panel";
import { requestBankChange } from "@/lib/finance/bank-actions";
import { PersonalDetailsForm } from "@/components/employees/personal-details-form";
import { AvatarUpload } from "@/components/employees/avatar-upload";
import { SignOutButton } from "@/components/shell/sign-out-button";
import { TimezoneSelect } from "@/components/shell/timezone-select";
import { AccessRegister } from "@/components/compliance/access-register";
import { Checklist } from "@/components/compliance/checklist";
import { IpRegister, type IpPrefill } from "@/components/compliance/ip-register";
import { loadAccessRegister, loadChecklist, loadIpRegister } from "@/lib/compliance/queries";
import { DiscordCard } from "@/components/discord/discord-card";
import { disconnectDiscord, startDiscordLink } from "@/lib/discord/actions";
import { requireEmployee } from "@/lib/auth/guards";
import { terms } from "@/lib/terms";
import { listDocuments } from "@/lib/documents/queries";
import { updateMyPersonalDetails } from "@/lib/employees/profile-actions";
import { embeddedDepartmentName } from "@/lib/settings/department-name";
import { createServerSupabase } from "@/lib/supabase/server";

const DISCORD_NOTICES: Record<string, string> = {
  "discord-linked": "Discord connected.",
  "discord-taken": "This Discord account is linked to someone else.",
  "discord-failed": "Could not connect Discord. Try again.",
};

export const metadata: Metadata = { title: "Profile" };

export default async function StaffProfilePage({ searchParams }: { searchParams: Promise<{ ip?: string; notice?: string }> }) {
  const user = await requireEmployee();
  const supabase = await createServerSupabase();
  const { data: emp, error } = await supabase
    .from("employees")
    .select(
      "employee_code, engagement_type, start_date, avatar_path, departments(name), preferred_name, phone, date_of_birth, address_line1, address_line2, city, state_region, postcode, country, linkedin_url, portfolio_url",
    )
    .eq("id", user.id)
    .maybeSingle();

  const documents = await listDocuments(user.id);

  const bank =
    emp?.engagement_type === "contractor" ? ((await supabase.rpc("my_bank_details")).data?.[0] ?? null) : null;

  const contractor = emp?.engagement_type === "contractor";
  const [checklist, ipRows, accessRows] = contractor
    ? await Promise.all([loadChecklist(user.id), loadIpRegister(user.id), loadAccessRegister(user.id)])
    : [[], [], []];
  // "Add to IP register" from a work update: pre-fill the date, summary and task link so nothing is typed twice.
  const { ip, notice } = await searchParams;
  const { data: discord } = await supabase.from("app_users").select("discord_linked_at").eq("id", user.id).maybeSingle();
  let prefill: IpPrefill | undefined;
  if (contractor && ip && /^[0-9a-f-]{36}$/.test(ip)) {
    const { data: wu } = await supabase
      .from("work_updates")
      .select("id, work_date, summary, work_update_tasks(task_id)")
      .eq("id", ip)
      .eq("employee_id", user.id)
      .maybeSingle();
    if (wu) {
      prefill = { contributedOn: wu.work_date, description: wu.summary.slice(0, 2000), workUpdateId: wu.id, taskId: wu.work_update_tasks[0]?.task_id ?? null };
    }
  }

  const startDate = emp?.start_date
    ? new Date(`${emp.start_date}T00:00:00Z`).toLocaleDateString("en-AU", {
        timeZone: "UTC",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : null;

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <h1 className="text-xl font-semibold tracking-tight">Profile</h1>
      <AvatarUpload employeeId={user.id} name={user.fullName} avatarPath={emp?.avatar_path ?? null} />
      <dl className="grid grid-cols-1 gap-3 rounded-lg border p-3 text-sm sm:grid-cols-2">
        <Item label="Full name" value={user.fullName} />
        <Item label="Username" value={user.username} />
        <Item label="Email" value={user.email} />
        <Item label={`${terms(emp?.engagement_type ?? "employee").person} ID`} value={emp?.employee_code} />
        <Item label="Department" value={embeddedDepartmentName(emp?.departments)} />
        <Item label="Start date" value={startDate} />
      </dl>
      {error || !emp ? (
        <p role="alert" className="text-sm text-muted-foreground">
          Your employee record isn&apos;t available yet. Please contact your administrator.
        </p>
      ) : null}
      {emp ? (
        <section aria-labelledby="profile-personal" className="flex flex-col gap-2">
          <h2 id="profile-personal" className="text-sm font-medium">
            Personal details
          </h2>
          <PersonalDetailsForm
            action={updateMyPersonalDetails}
            values={{
              preferredName: emp.preferred_name ?? "",
              phone: emp.phone ?? "",
              dateOfBirth: emp.date_of_birth ?? "",
              addressLine1: emp.address_line1 ?? "",
              addressLine2: emp.address_line2 ?? "",
              city: emp.city ?? "",
              stateRegion: emp.state_region ?? "",
              postcode: emp.postcode ?? "",
              country: emp.country ?? "",
              linkedinUrl: emp.linkedin_url ?? "",
              portfolioUrl: emp.portfolio_url ?? "",
            }}
          />
        </section>
      ) : null}
      {emp?.engagement_type === "contractor" ? (
        <section aria-labelledby="profile-payment" className="flex flex-col gap-2">
          <h2 id="profile-payment" className="text-sm font-medium">
            Payment details
          </h2>
          <PaymentDetails
            summary={{ last4: bank?.last4 ?? null, approvedOn: null, pendingLast4: bank?.pending_last4 ?? null }}
            action={requestBankChange}
          />
        </section>
      ) : null}
      {contractor ? (
        <section id="compliance" aria-labelledby="profile-compliance" className="flex flex-col gap-3">
          <h2 id="profile-compliance" className="text-sm font-medium">Compliance</h2>
          <Checklist employeeId={user.id} rows={checklist} mode="staff" />
          <h3 className="text-sm font-medium">IP contributions</h3>
          <IpRegister employeeId={user.id} rows={ipRows} mode="staff" prefill={prefill} />
          <h3 className="text-sm font-medium">Your access</h3>
          <AccessRegister employeeId={user.id} rows={accessRows} mode="staff" />
        </section>
      ) : null}
      <section aria-labelledby="profile-discord" className="flex flex-col gap-2">
        <h2 id="profile-discord" className="text-sm font-medium">
          Discord
        </h2>
        <DiscordCard
          linked={!!discord?.discord_linked_at}
          enabled={process.env.NEXT_PUBLIC_DISCORD_LOGIN_ENABLED === "true"}
          connectAction={startDiscordLink}
          disconnectAction={disconnectDiscord}
          notice={DISCORD_NOTICES[notice ?? ""]}
        />
      </section>
      <section aria-labelledby="profile-documents" className="flex flex-col gap-2">
        <h2 id="profile-documents" className="text-sm font-medium">
          Documents
        </h2>
        <DocumentList documents={documents} mode="staff" employeeId={user.id} displayTz={user.displayTz} />
      </section>
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Display time zone</span>
          <TimezoneSelect value={user.displayTz} />
        </div>
        <SignOutButton />
      </div>
    </div>
  );
}

function Item({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words font-medium">{value || "—"}</dd>
    </div>
  );
}

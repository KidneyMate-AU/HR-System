import type { Metadata } from "next";
import { DocumentList } from "@/components/documents/document-list";
import { AvatarUpload } from "@/components/employees/avatar-upload";
import { SignOutButton } from "@/components/shell/sign-out-button";
import { TimezoneSelect } from "@/components/shell/timezone-select";
import { requireEmployee } from "@/lib/auth/guards";
import { listDocuments } from "@/lib/documents/queries";
import { embeddedDepartmentName } from "@/lib/settings/department-name";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Profile" };

export default async function StaffProfilePage() {
  const user = await requireEmployee();
  const supabase = await createServerSupabase();
  const { data: emp, error } = await supabase
    .from("employees")
    .select("employee_code, start_date, avatar_path, departments(name)")
    .eq("id", user.id)
    .maybeSingle();

  const documents = await listDocuments(user.id);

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
        <Item label="Employee ID" value={emp?.employee_code} />
        <Item label="Department" value={embeddedDepartmentName(emp?.departments)} />
        <Item label="Start date" value={startDate} />
      </dl>
      {error || !emp ? (
        <p role="alert" className="text-sm text-muted-foreground">
          Your employee record isn&apos;t available yet. Please contact your administrator.
        </p>
      ) : null}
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

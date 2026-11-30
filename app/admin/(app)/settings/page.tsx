import type { Metadata } from "next";
import { DepartmentsTable } from "@/components/settings/departments-table";
import { OrganisationForm } from "@/components/settings/organisation-form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requireAdmin } from "@/lib/auth/guards";
import {
  createDepartment,
  renameDepartment,
  setDepartmentArchived,
  updateOrganisation,
} from "@/lib/settings/actions";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  await requireAdmin();
  const { tab } = await searchParams;
  const supabase = await createServerSupabase();
  const [org, depts] = await Promise.all([
    supabase.from("org_settings").select("*").maybeSingle(),
    supabase.from("departments").select("id, name, archived_at").order("name"),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
      <Tabs defaultValue={tab === "departments" ? "departments" : "organisation"}>
        <TabsList>
          <TabsTrigger value="organisation">Organisation</TabsTrigger>
          <TabsTrigger value="departments">Departments</TabsTrigger>
        </TabsList>
        <TabsContent value="organisation" className="pt-2">
          {org.error || !org.data ? (
            <p role="alert" className="text-sm text-destructive">
              Couldn&apos;t load organisation details. Refresh to try again.
            </p>
          ) : (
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
      </Tabs>
    </div>
  );
}

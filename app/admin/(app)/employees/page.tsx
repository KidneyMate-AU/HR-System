import type { Metadata } from "next";
import Link from "next/link";
import { PlusIcon } from "lucide-react";
import { EmployeeTable } from "@/components/employees/employee-table";
import { buttonVariants } from "@/components/ui/button";
import { requireAdmin, type AccountStatus } from "@/lib/auth/guards";
import { STATUS_LABELS } from "@/lib/employees/labels";
import { listEmployees } from "@/lib/employees/queries";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "People" };

type SearchParams = { q?: string | string[]; status?: string | string[]; department?: string | string[]; type?: string | string[] };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function parseStatus(v: string | undefined): AccountStatus | undefined {
  return v && Object.hasOwn(STATUS_LABELS, v) ? (v as AccountStatus) : undefined;
}

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin();
  const params = await searchParams;
  const q = first(params.q)?.trim() || undefined;
  const status = parseStatus(first(params.status));
  const departmentId = first(params.department) || undefined;
  const type = first(params.type);
  const engagementType = type === "employee" || type === "contractor" ? type : undefined;

  const supabase = await createServerSupabase();
  const [employees, depts] = await Promise.all([
    listEmployees({ q, status, departmentId, engagementType }),
    supabase.from("departments").select("id, name, archived_at").order("name"),
  ]);
  if (depts.error) throw new Error(`Could not load departments: ${depts.error.message}`);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-tight">People</h1>
        <Link href="/employees/new" className={buttonVariants()}>
          <PlusIcon aria-hidden />
          New person
        </Link>
      </div>
      <EmployeeTable
        employees={employees}
        departments={depts.data.map((d) => ({ id: d.id, name: d.name, archived: !!d.archived_at }))}
      />
    </div>
  );
}

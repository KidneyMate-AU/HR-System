import type { Metadata } from "next";
import Link from "next/link";
import { NewEmployeeForm } from "@/components/employees/new-employee-form";
import { requireAdmin } from "@/lib/auth/guards";
import { createEmployee } from "@/lib/employees/actions";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "New employee" };

export default async function NewEmployeePage() {
  await requireAdmin();
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("departments")
    .select("id, name")
    .is("archived_at", null)
    .order("name");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Link href="/employees" className="w-fit text-sm text-muted-foreground hover:text-foreground">
          Employees
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">New employee</h1>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          Couldn&apos;t load departments. Refresh to try again.
        </p>
      ) : data.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Add a department in{" "}
          <Link href="/settings?tab=departments" className="underline underline-offset-4">
            Settings
          </Link>{" "}
          before adding employees.
        </p>
      ) : (
        <NewEmployeeForm departments={data} action={createEmployee} />
      )}
    </div>
  );
}

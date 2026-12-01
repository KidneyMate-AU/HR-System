import type { Metadata } from "next";
import { AdminDetail } from "@/components/work-updates/admin-detail";
import { AdminList } from "@/components/work-updates/admin-list";
import { requireAdmin } from "@/lib/auth/guards";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Work Updates" };

type Params = { person?: string; department?: string; from?: string; to?: string; id?: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
const field = "h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm";

export default async function AdminWorkUpdatesPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const q = await searchParams;
  const supabase = await createServerSupabase();

  let query = supabase
    .from("work_updates")
    .select("id, work_date, status, drive_status, employee_id, employees!inner(department_id, app_users(full_name), departments(name))")
    .order("work_date", { ascending: false })
    .limit(100);
  if (q.person && UUID.test(q.person)) query = query.eq("employee_id", q.person);
  if (q.department && UUID.test(q.department)) query = query.eq("employees.department_id", q.department);
  if (q.from && DATE.test(q.from)) query = query.gte("work_date", q.from);
  if (q.to && DATE.test(q.to)) query = query.lte("work_date", q.to);

  const [list, people, depts, detail] = await Promise.all([
    query,
    supabase.from("employees").select("id, app_users(full_name)").order("employee_code"),
    supabase.from("departments").select("id, name").order("name"),
    q.id && UUID.test(q.id)
      ? supabase
          .from("work_updates")
          .select(
            "id, employee_id, work_date, status, drive_status, summary, links, review_note, drive_folder_id, employees(app_users(full_name)), work_update_attachments(id, file_name, drive_file_id), work_update_revisions(id, summary, created_at)",
          )
          .eq("id", q.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const rows = (list.data ?? []).map((r) => {
    const e = one(r.employees);
    return {
      id: r.id,
      workDate: r.work_date,
      status: r.status,
      driveStatus: r.drive_status,
      person: one(e?.app_users)?.full_name ?? "Unknown",
      department: one(e?.departments)?.name ?? "",
    };
  });
  const d = detail.data;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Work Updates</h1>
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="grid gap-1">Person
          <select name="person" defaultValue={q.person ?? ""} className={field}>
            <option value="">Everyone</option>
            {(people.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>{one(p.app_users)?.full_name ?? p.id}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">Department
          <select name="department" defaultValue={q.department ?? ""} className={field}>
            <option value="">All</option>
            {(depts.data ?? []).map((x) => (
              <option key={x.id} value={x.id}>{x.name}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">From <input type="date" name="from" defaultValue={q.from ?? ""} className={field} /></label>
        <label className="grid gap-1">To <input type="date" name="to" defaultValue={q.to ?? ""} className={field} /></label>
        <button type="submit" className="h-8 rounded-lg border px-3">Filter</button>
      </form>
      {list.error ? <p role="alert" className="text-sm text-destructive">Couldn&apos;t load work updates.</p> : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <AdminList rows={rows} selectedId={d?.id} />
        {d ? (
          <AdminDetail
            key={d.id}
            d={{
              id: d.id,
              employeeId: d.employee_id,
              person: one(one(d.employees)?.app_users)?.full_name ?? "Unknown",
              workDate: d.work_date,
              status: d.status,
              driveStatus: d.drive_status,
              summary: d.summary,
              links: Array.isArray(d.links) ? d.links.filter((l): l is string => typeof l === "string") : [],
              reviewNote: d.review_note,
              driveFolderUrl: d.drive_folder_id ? `https://drive.google.com/drive/folders/${d.drive_folder_id}` : null,
              attachments: d.work_update_attachments.map((a) => ({ id: a.id, fileName: a.file_name, inDrive: !!a.drive_file_id })),
              revisions: [...d.work_update_revisions]
                .sort((a, b) => b.created_at.localeCompare(a.created_at))
                .map((r) => ({ id: r.id, createdAt: r.created_at, summary: r.summary })),
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { TaskDetail } from "@/components/tasks/task-detail";
import { TaskFormDialog } from "@/components/tasks/task-form";
import { requireAdmin } from "@/lib/auth/guards";
import { getTask, getTaskThread, listTasks } from "@/lib/tasks/queries";
import { PRIORITY_LABELS, STATUS_LABELS, TASK_STATUSES } from "@/lib/tasks/schema";
import { createAdminSupabase } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Tasks" };
type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const field = "h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30";

export default async function AdminTasksPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin();
  const p = await searchParams;
  const status = TASK_STATUSES.find((s) => s === first(p.status));
  const employeeId = first(p.employee);
  const departmentId = first(p.department);
  const db = createAdminSupabase();
  const [tasks, emps, depts] = await Promise.all([
    listTasks({ status, employeeId, departmentId }),
    db.from("app_users").select("id, full_name").eq("role", "employee").in("status", ["onboarding", "active"]).order("full_name"),
    db.from("departments").select("id, name").is("archived_at", null).order("name"),
  ]);
  const employees = (emps.data ?? []).map((e) => ({ id: e.id, name: e.full_name }));
  const departments = (depts.data ?? []).map((d) => ({ id: d.id, name: d.name }));
  const { data: org } = await db.from("org_settings").select("reporting_tz").eq("id", true).maybeSingle();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: org?.reporting_tz ?? "UTC" }).format(new Date());
  const rows = first(p.overdue) ? tasks.filter((t) => t.dueDate && t.dueDate < today && t.status !== "completed") : tasks;
  const selectedId = first(p.id);
  const selected = selectedId && z.uuid().safeParse(selectedId).success ? await getTask(selectedId) : null;
  const thread = selected ? await getTaskThread(selected.id) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-tight">Tasks</h1>
        <TaskFormDialog employees={employees} departments={departments} />
      </div>
      <form className="flex flex-wrap items-end gap-2" aria-label="Filter tasks">
        <select name="status" defaultValue={status ?? ""} aria-label="Status" className={field}>
          <option value="">All statuses</option>
          {TASK_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        <select name="employee" defaultValue={employeeId ?? ""} aria-label="Assignee" className={field}>
          <option value="">Any person</option>
          {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <select name="department" defaultValue={departmentId ?? ""} aria-label="Department" className={field}>
          <option value="">Any department</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" name="overdue" value="1" defaultChecked={!!first(p.overdue)} /> Overdue
        </label>
        <button type="submit" className="h-8 rounded-lg border px-3 text-sm">Filter</button>
      </form>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tasks match.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {rows.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <Link href={`/tasks?id=${t.id}`} className="font-medium underline-offset-2 hover:underline">{t.title}</Link>
              <span className="text-xs text-muted-foreground">
                {t.assigneeName} · {PRIORITY_LABELS[t.priority]} · {STATUS_LABELS[t.status]}
                {t.dueDate ? ` · due ${t.dueDate}` : ""}
                {t.dueDate && t.dueDate < today && t.status !== "completed" ? " · overdue" : ""}
              </span>
              <TaskFormDialog
                employees={employees}
                departments={departments}
                task={{
                  id: t.id,
                  values: {
                    title: t.title, description: t.description,
                    assigneeKind: t.assigneeEmployeeId ? "employee" : "department",
                    assigneeId: (t.assigneeEmployeeId ?? t.assigneeDepartmentId)!,
                    priority: t.priority, startDate: t.startDate ?? "", dueDate: t.dueDate ?? "",
                  },
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {selected && thread ? <TaskDetail task={selected} {...thread} isAdmin /> : null}
    </div>
  );
}

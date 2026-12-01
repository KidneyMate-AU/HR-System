import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import type { TaskPriority, TaskStatus } from "./schema";

export type TaskRow = {
  id: string;
  title: string;
  description: string;
  assigneeEmployeeId: string | null;
  assigneeDepartmentId: string | null;
  assigneeName: string;
  priority: TaskPriority;
  startDate: string | null;
  dueDate: string | null;
  status: TaskStatus;
};

const COLUMNS =
  "id, title, description, assignee_employee_id, assignee_department_id, priority, start_date, due_date, status";

/** Tasks the signed-in user's RLS lets them see, with assignee names resolved. */
export async function listTasks(filter: { status?: TaskStatus; employeeId?: string; departmentId?: string } = {}): Promise<TaskRow[]> {
  const db = await createServerSupabase();
  let q = db.from("tasks").select(COLUMNS).order("due_date", { ascending: true, nullsFirst: false }).limit(500);
  if (filter.status) q = q.eq("status", filter.status);
  if (filter.employeeId) q = q.eq("assignee_employee_id", filter.employeeId);
  if (filter.departmentId) q = q.eq("assignee_department_id", filter.departmentId);
  const { data, error } = await q;
  if (error) throw new Error(`Could not load tasks: ${error.message}`);
  return withNames(data);
}

export async function getTask(id: string): Promise<TaskRow | null> {
  const db = await createServerSupabase();
  const { data, error } = await db.from("tasks").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load the task: ${error.message}`);
  return data ? (await withNames([data]))[0]! : null;
}

// Names come from the service role (employees can't read other users), but only for rows RLS already returned.
async function withNames(rows: Array<Record<string, unknown>>): Promise<TaskRow[]> {
  const db = createAdminSupabase();
  const [people, depts] = await Promise.all([db.from("app_users").select("id, full_name"), db.from("departments").select("id, name")]);
  const name = new Map<string, string>();
  for (const p of people.data ?? []) name.set(p.id, p.full_name);
  for (const d of depts.data ?? []) name.set(d.id, `${d.name} (department)`);
  return rows.map((r) => ({
    id: r.id as string,
    title: r.title as string,
    description: r.description as string,
    assigneeEmployeeId: r.assignee_employee_id as string | null,
    assigneeDepartmentId: r.assignee_department_id as string | null,
    assigneeName: name.get((r.assignee_employee_id ?? r.assignee_department_id) as string) ?? "Unknown",
    priority: r.priority as TaskPriority,
    startDate: r.start_date as string | null,
    dueDate: r.due_date as string | null,
    status: r.status as TaskStatus,
  }));
}

export type TaskComment = { id: string; authorName: string; body: string; createdAt: string };
export type TaskAttachment = { id: string; fileName: string; sizeBytes: number; createdAt: string };

export async function getTaskThread(taskId: string): Promise<{ comments: TaskComment[]; attachments: TaskAttachment[] }> {
  const db = await createServerSupabase();
  const [c, a] = await Promise.all([
    db.from("task_comments").select("id, author_id, body, created_at").eq("task_id", taskId).order("created_at"),
    db.from("task_attachments").select("id, file_name, size_bytes, created_at").eq("task_id", taskId).order("created_at"),
  ]);
  if (c.error || a.error) throw new Error("Could not load the task thread.");
  const { data: people } = await createAdminSupabase().from("app_users").select("id, full_name").in("id", [...new Set(c.data.map((x) => x.author_id))]);
  const name = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  return {
    comments: c.data.map((x) => ({ id: x.id, authorName: name.get(x.author_id) ?? "Someone", body: x.body, createdAt: x.created_at })),
    attachments: a.data.map((x) => ({ id: x.id, fileName: x.file_name, sizeBytes: x.size_bytes, createdAt: x.created_at })),
  };
}

import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { TaskDetail } from "@/components/tasks/task-detail";
import { requireEmployee } from "@/lib/auth/guards";
import { getTask, getTaskThread, listTasks } from "@/lib/tasks/queries";
import { STATUS_LABELS, taskBucket } from "@/lib/tasks/schema";

export const metadata: Metadata = { title: "My tasks" };
const GROUPS = [
  ["overdue", "Overdue"],
  ["soon", "Due soon"],
  ["upcoming", "Upcoming"],
  ["done", "Done"],
] as const;

export default async function StaffTasksPage({ searchParams }: { searchParams: Promise<{ id?: string | string[] }> }) {
  const user = await requireEmployee();
  const { id } = await searchParams;
  const tasks = await listTasks();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: user.displayTz }).format(new Date());
  const selected = typeof id === "string" && z.uuid().safeParse(id).success ? await getTask(id) : null;
  const thread = selected ? await getTaskThread(selected.id) : null;

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <h1 className="text-xl font-semibold tracking-tight">My tasks</h1>
      {tasks.length === 0 ? <p className="text-sm text-muted-foreground">No tasks assigned to you.</p> : null}
      {GROUPS.map(([key, label]) => {
        const items = tasks.filter((t) => taskBucket(t, today) === key);
        if (items.length === 0) return null;
        return (
          <section key={key} aria-label={label} className="flex flex-col gap-1.5">
            <h2 className="text-sm font-medium">{label}</h2>
            <ul className="divide-y rounded-lg border">
              {items.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 p-3 text-sm">
                  <Link href={`/tasks?id=${t.id}`} className="font-medium underline-offset-2 hover:underline">{t.title}</Link>
                  <span className="text-xs text-muted-foreground">
                    {STATUS_LABELS[t.status]}{t.dueDate ? ` · due ${t.dueDate}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {selected && thread ? <TaskDetail task={selected} {...thread} isAdmin={false} /> : null}
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { saveTask } from "@/lib/tasks/actions";
import { PRIORITY_LABELS, TASK_PRIORITIES, type TaskInput } from "@/lib/tasks/schema";

const field = "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30";

export type Option = { id: string; name: string };

export function TaskFormDialog({
  task,
  employees,
  departments,
}: {
  task?: { id: string; values: TaskInput };
  employees: Option[];
  departments: Option[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [kind, setKind] = useState<"employee" | "department">(task?.values.assigneeKind ?? "employee");

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => String(f.get(k) ?? "");
    start(async () => {
      const res = await saveTask(task?.id ?? null, {
        title: s("title"), description: s("description"), assigneeKind: kind, assigneeId: s("assigneeId"),
        priority: s("priority") as TaskInput["priority"], startDate: s("startDate"), dueDate: s("dueDate"),
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        return void toast.error(res.error);
      }
      setOpen(false);
      router.refresh();
    });
  }

  const options = kind === "employee" ? employees : departments;
  const err = (k: string) => (errors[k] ? <p role="alert" className="text-xs text-destructive">{errors[k]}</p> : null);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size={task ? "sm" : "default"} variant={task ? "ghost" : "default"} />}>
        {task ? "Edit" : "New task"}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{task ? "Edit task" : "New task"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3" noValidate>
          <label className="grid gap-1 text-sm">Title
            <input name="title" defaultValue={task?.values.title} maxLength={160} className={field} />{err("title")}
          </label>
          <label className="grid gap-1 text-sm">Description
            <textarea name="description" defaultValue={task?.values.description} maxLength={10000} rows={3}
              className="rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm dark:bg-input/30" />{err("description")}
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1 text-sm">Assign to
              <select value={kind} onChange={(e) => setKind(e.target.value as "employee" | "department")} className={field}>
                <option value="employee">A person</option>
                <option value="department">A department</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">Assignee
              <select key={kind} name="assigneeId" defaultValue={task?.values.assigneeKind === kind ? task.values.assigneeId : ""} className={field}>
                <option value="" disabled>Choose…</option>
                {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>{err("assigneeId")}
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <label className="grid gap-1 text-sm">Priority
              <select name="priority" defaultValue={task?.values.priority ?? "normal"} className={field}>
                {TASK_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">Start
              <input type="date" name="startDate" defaultValue={task?.values.startDate as string | undefined} className={field} />{err("startDate")}
            </label>
            <label className="grid gap-1 text-sm">Due
              <input type="date" name="dueDate" defaultValue={task?.values.dueDate as string | undefined} className={field} />{err("dueDate")}
            </label>
          </div>
          <Button type="submit" disabled={pending}>{task ? "Save" : "Create task"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

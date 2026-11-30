import { z } from "zod";

export const TASK_STATUSES = ["upcoming", "todo", "in_progress", "blocked", "submitted", "completed"] as const;
export const TASK_PRIORITIES = ["low", "normal", "high"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  upcoming: "Upcoming",
  todo: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  submitted: "Submitted",
  completed: "Completed",
};
export const PRIORITY_LABELS: Record<TaskPriority, string> = { low: "Low", normal: "Normal", high: "High" };

/** Statuses an employee may set themselves. */
export const EMPLOYEE_STATUSES = ["in_progress", "blocked", "submitted"] as const;

export const TASK_BUCKET = "task-attachments";
export const TASK_MIME_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/csv",
] as const;
export const MAX_TASK_FILE_BYTES = 10485760;
const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
  "text/csv": "csv",
};
export const taskFileExtension = (mime: string): string | null => EXT[mime] ?? null;

/** An error message for a file that can't be attached, or null. */
export function validateTaskFile(f: { mimeType: string; sizeBytes: number }): string | null {
  if (!taskFileExtension(f.mimeType)) return "That file type isn't allowed. Use PDF, PNG, JPEG, Word, text or CSV.";
  if (!Number.isFinite(f.sizeBytes) || f.sizeBytes <= 0) return "That file is empty.";
  if (f.sizeBytes > MAX_TASK_FILE_BYTES) return "Files must be 10 MB or smaller.";
  return null;
}

const date = z.iso.date("Enter a valid date.");
export const taskSchema = z
  .object({
    title: z.string().trim().min(1, "Enter a title.").max(160, "Must be 160 characters or fewer."),
    description: z.string().trim().max(10000, "Must be 10,000 characters or fewer."),
    assigneeKind: z.enum(["employee", "department"]),
    assigneeId: z.uuid("Choose an assignee."),
    priority: z.enum(TASK_PRIORITIES),
    startDate: z.preprocess((v) => (v === "" ? undefined : v), date.optional()),
    dueDate: z.preprocess((v) => (v === "" ? undefined : v), date.optional()),
  })
  .refine((t) => !t.startDate || !t.dueDate || t.dueDate >= t.startDate, {
    path: ["dueDate"],
    message: "The due date can't be before the start date.",
  });
export type TaskInput = z.input<typeof taskSchema>;

/** Staff grouping: Overdue / Due soon (within 3 days) / Upcoming / Done. `today` is YYYY-MM-DD. */
export function taskBucket(t: { status: TaskStatus; dueDate: string | null }, today: string): "overdue" | "soon" | "upcoming" | "done" {
  if (t.status === "completed" || t.status === "submitted") return "done";
  if (t.dueDate && t.dueDate < today) return "overdue";
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 3);
  if (t.dueDate && t.dueDate <= soon.toISOString().slice(0, 10)) return "soon";
  return "upcoming";
}

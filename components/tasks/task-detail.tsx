"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { uploadToSignedUrlWithProgress } from "@/components/documents/upload-file";
import { Button } from "@/components/ui/button";
import { addTaskComment, finalizeTaskAttachment, getTaskAttachmentUrl, prepareTaskAttachment, setTaskStatus } from "@/lib/tasks/actions";
import type { TaskAttachment, TaskComment, TaskRow } from "@/lib/tasks/queries";
import { EMPLOYEE_STATUSES, STATUS_LABELS, validateTaskFile, type TaskStatus } from "@/lib/tasks/schema";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.docx,.txt,.csv";

export function TaskDetail({
  task,
  comments,
  attachments,
  isAdmin,
}: {
  task: TaskRow;
  comments: TaskComment[];
  attachments: TaskAttachment[];
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [body, setBody] = useState("");
  const [note, setNote] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, done?: () => void) {
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error ?? "Something went wrong.");
      done?.();
      router.refresh();
    });
  }
  const setStatus = (s: TaskStatus, comment?: string) => run(() => setTaskStatus(task.id, s, comment), () => setNote(""));

  async function upload(file: File) {
    const bad = validateTaskFile({ mimeType: file.type, sizeBytes: file.size });
    if (bad) return void toast.error(bad);
    setUploading(true);
    try {
      const prep = await prepareTaskAttachment({ taskId: task.id, fileName: file.name, mimeType: file.type, sizeBytes: file.size });
      if (!prep.ok || !prep.uploadUrl || !prep.pendingId) throw new Error(prep.ok ? "Something went wrong." : prep.error);
      await uploadToSignedUrlWithProgress(prep.uploadUrl, file, () => {});
      const done = await finalizeTaskAttachment(prep.pendingId);
      if (!done.ok) throw new Error(done.error);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function download(id: string) {
    const res = await getTaskAttachmentUrl(id);
    if (res.ok && res.url) window.location.assign(res.url);
    else toast.error(res.ok ? "Something went wrong." : res.error);
  }

  const locked = !isAdmin && (task.status === "completed" || task.status === "submitted");
  return (
    <section aria-label={`Task: ${task.title}`} className="flex flex-col gap-4 rounded-lg border p-4">
      <div>
        <h2 className="text-base font-semibold">{task.title}</h2>
        <p className="text-xs text-muted-foreground">
          {STATUS_LABELS[task.status]} · {task.assigneeName}
          {task.dueDate ? ` · due ${task.dueDate}` : ""}
        </p>
        {task.description ? <p className="mt-2 whitespace-pre-wrap text-sm">{task.description}</p> : null}
      </div>

      <div className="flex flex-col gap-2">
        {isAdmin ? (
          <>
            <label className="text-xs text-muted-foreground" htmlFor="task-note">
              Comment (required when sending back to In progress)
            </label>
            <textarea id="task-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} rows={2}
              className="rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm dark:bg-input/30" />
          </>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {(isAdmin ? (["in_progress", "completed"] as const) : EMPLOYEE_STATUSES).map((s) => (
            <Button key={s} size="sm" variant="outline" disabled={pending || locked || task.status === s}
              onClick={() => setStatus(s, isAdmin ? note : undefined)}>
              {isAdmin && s === "in_progress" ? "Send back to In progress" : isAdmin ? "Mark completed" : s === "submitted" ? "Submit for review" : `Mark ${STATUS_LABELS[s].toLowerCase()}`}
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium">Attachments</h3>
        {attachments.length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : null}
        <ul className="flex flex-col gap-1 text-sm">
          {attachments.map((a) => (
            <li key={a.id}>
              <button type="button" className="underline underline-offset-2" onClick={() => download(a.id)}>
                {a.fileName}
              </button>{" "}
              <span className="text-xs text-muted-foreground">{Math.ceil(a.sizeBytes / 1024)} KB</span>
            </li>
          ))}
        </ul>
        <input ref={fileInput} type="file" accept={ACCEPT} disabled={uploading || locked} aria-label="Attach a file"
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} className="text-sm" />
        <p className="text-xs text-muted-foreground">PDF, PNG, JPEG, Word, text or CSV, up to 10 MB.</p>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">Comments</h3>
        {comments.length === 0 ? <p className="text-sm text-muted-foreground">No comments yet.</p> : null}
        {comments.map((c) => (
          <div key={c.id} className="rounded-md bg-muted/50 p-2 text-sm">
            <div className="text-xs text-muted-foreground">
              {c.authorName} · {new Date(c.createdAt).toLocaleString("en-AU")}
            </div>
            <p className="whitespace-pre-wrap">{c.body}</p>
          </div>
        ))}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (body.trim()) run(() => addTaskComment(task.id, body), () => setBody(""));
          }}
        >
          <input value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} aria-label="Add a comment"
            placeholder="Add a comment" className="h-8 flex-1 rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30" />
          <Button type="submit" size="sm" disabled={pending || !body.trim()}>
            Post
          </Button>
        </form>
      </div>
    </section>
  );
}

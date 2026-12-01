"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { saveWorkUpdate } from "@/lib/work-updates/actions";
import { AttachmentUploader } from "./attachment-uploader";
import { StatusBadge, SyncBadge } from "./history";

type Props = {
  workDate: string;
  /** Tasks that can be linked: the user's visible, not-completed tasks plus any already linked. */
  tasks: { id: string; title: string }[];
  update: {
    id: string;
    status: string;
    driveStatus: string;
    summary: string;
    links: string[];
    reviewNote: string | null;
    attachments: { id: string; fileName: string; inDrive: boolean }[];
    taskIds: string[];
  } | null;
};

const MAX_TASKS = 20;

export function WorkUpdateForm({ workDate, tasks, update }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [summary, setSummary] = useState(update?.summary ?? "");
  const [links, setLinks] = useState((update?.links ?? []).join("\n"));
  const [taskIds, setTaskIds] = useState<string[]>(update?.taskIds ?? []);
  // Untouched, the saved links are left alone rather than replaced.
  const [tasksTouched, setTasksTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = update?.status === "reviewed";

  function save(submit: boolean) {
    if (submit && !summary.trim()) return setError("Write a summary before submitting.");
    setError(null);
    start(async () => {
      const res = await saveWorkUpdate({ workDate, summary, links: links.split("\n"), submit, taskIds: tasksTouched ? taskIds : undefined });
      if (!res.ok) return setError(res.error);
      toast.success(submit ? "Update submitted" : "Draft saved");
      router.refresh();
    });
  }

  return (
    <form onSubmit={(e) => e.preventDefault()} className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={update?.status ?? "pending"} />
        {update ? <SyncBadge status={update.driveStatus} /> : null}
      </div>
      {update?.status === "changes_requested" && update.reviewNote ? (
        <p role="status" className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          Changes requested: {update.reviewNote}
        </p>
      ) : null}
      <div className="grid gap-1.5">
        <Label htmlFor="wu-summary">What did you work on?</Label>
        <textarea
          id="wu-summary"
          value={summary}
          maxLength={10000}
          rows={8}
          disabled={locked || pending}
          onChange={(e) => setSummary(e.target.value)}
          className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="wu-links">Links (one per line, up to 20)</Label>
        <textarea
          id="wu-links"
          value={links}
          rows={3}
          disabled={locked || pending}
          onChange={(e) => setLinks(e.target.value)}
          className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
        />
      </div>
      {tasks.length ? (
        <fieldset className="grid gap-1.5" disabled={locked || pending}>
          <legend className="mb-1.5 text-sm font-medium">Tasks worked on (up to {MAX_TASKS})</legend>
          {tasks.map((t) => {
            const checked = taskIds.includes(t.id);
            return (
              <label key={t.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && taskIds.length >= MAX_TASKS}
                  onChange={() => {
                    setTasksTouched(true);
                    setTaskIds(checked ? taskIds.filter((id) => id !== t.id) : [...taskIds, t.id]);
                  }}
                />
                {t.title}
              </label>
            );
          })}
        </fieldset>
      ) : null}
      {update ? (
        <>
          <ul className="text-sm">
            {update.attachments.map((a) => (
              <li key={a.id}>
                {a.inDrive ? (
                  <span>{a.fileName} (in Drive)</span>
                ) : (
                  <a className="underline-offset-4 hover:underline" href={`/api/work-updates/attachments/${a.id}?disposition=attachment`}>
                    {a.fileName}
                  </a>
                )}
              </li>
            ))}
          </ul>
          <AttachmentUploader workUpdateId={update.id} disabled={locked} />
        </>
      ) : (
        <p className="text-xs text-muted-foreground">Save a draft to attach files.</p>
      )}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {locked ? (
        <p className="text-sm text-muted-foreground">This update has been reviewed and can&apos;t be changed.</p>
      ) : (
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={() => save(false)}>
            Save draft
          </Button>
          <Button type="button" disabled={pending} onClick={() => save(true)}>
            {pending ? "Saving…" : "Submit"}
          </Button>
        </div>
      )}
    </form>
  );
}

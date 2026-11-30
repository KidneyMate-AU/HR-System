"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { retryDriveSync, reviewWorkUpdate } from "@/lib/work-updates/actions";
import { StatusBadge, SyncBadge } from "./history";

export type AdminDetailData = {
  id: string;
  employeeId: string;
  person: string;
  workDate: string;
  status: string;
  driveStatus: string;
  summary: string;
  links: string[];
  reviewNote: string | null;
  driveFolderUrl: string | null;
  attachments: { id: string; fileName: string; inDrive: boolean }[];
  revisions: { id: string; createdAt: string; summary: string }[];
};

export function AdminDetail({ d }: { d: AdminDetailData }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reviewable = d.status !== "pending";

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    setError(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) return setError(res.error ?? "Something went wrong.");
      toast.success(done);
      router.refresh();
    });
  }

  return (
    <section className="grid gap-3 rounded-lg border p-3 text-sm" aria-label="Work update detail">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium">{d.person} · {d.workDate}</h2>
        <StatusBadge status={d.status} />
        <SyncBadge status={d.driveStatus} />
        {d.driveStatus === "failed" ? (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => retryDriveSync(d.id), "Synced to Drive")}>
            Retry
          </Button>
        ) : null}
        <Link className="underline-offset-4 hover:underline" href={`/attendance/${d.employeeId}/${d.workDate}`}>Attendance for this day</Link>
        {d.driveFolderUrl ? (
          <a className="underline-offset-4 hover:underline" href={d.driveFolderUrl} target="_blank" rel="noopener noreferrer">
            Open in Drive
          </a>
        ) : null}
      </div>
      <p className="whitespace-pre-wrap">{d.summary || "(no summary)"}</p>
      {d.links.length ? (
        <ul className="list-disc pl-5">
          {d.links.map((l) => (
            <li key={l}>
              <a className="underline-offset-4 hover:underline" href={l} target="_blank" rel="noopener noreferrer">{l}</a>
            </li>
          ))}
        </ul>
      ) : null}
      {d.attachments.length ? (
        <ul>
          {d.attachments.map((a) => (
            <li key={a.id}>
              {a.inDrive ? (
                <span>{a.fileName} (in Drive)</span>
              ) : (
                <>
                  <a className="underline-offset-4 hover:underline" href={`/api/work-updates/attachments/${a.id}`} target="_blank" rel="noopener noreferrer">{a.fileName}</a>{" "}
                  <a className="text-muted-foreground underline-offset-4 hover:underline" href={`/api/work-updates/attachments/${a.id}?disposition=attachment`}>download</a>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {d.reviewNote ? <p className="text-muted-foreground">Last review note: {d.reviewNote}</p> : null}
      <details>
        <summary className="cursor-pointer">Revisions ({d.revisions.length})</summary>
        <ul className="mt-1 divide-y rounded-lg border">
          {d.revisions.map((r) => (
            <li key={r.id} className="px-3 py-1.5">
              <time className="text-xs text-muted-foreground" dateTime={r.createdAt}>{new Date(r.createdAt).toUTCString()}</time>
              <p className="line-clamp-3">{r.summary || "(empty)"}</p>
            </li>
          ))}
        </ul>
      </details>
      {reviewable ? (
        <div className="grid gap-2">
          <label htmlFor="wu-note" className="font-medium">Note (required to request changes)</label>
          <textarea
            id="wu-note"
            rows={3}
            value={note}
            maxLength={2000}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
          />
          {error ? <p role="alert" className="text-destructive">{error}</p> : null}
          <div className="flex gap-2">
            <Button disabled={pending} onClick={() => run(() => reviewWorkUpdate(d.id, "reviewed", note), "Marked reviewed")}>
              Mark reviewed
            </Button>
            <Button variant="outline" disabled={pending} onClick={() => run(() => reviewWorkUpdate(d.id, "changes_requested", note), "Changes requested")}>
              Request changes
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

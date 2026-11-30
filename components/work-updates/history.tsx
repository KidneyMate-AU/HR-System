import Link from "next/link";
import { Badge } from "@/components/ui/badge";

export const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  submitted: "Submitted",
  changes_requested: "Changes requested",
  reviewed: "Reviewed",
};
export const SYNC_LABEL: Record<string, string> = {
  not_configured: "Drive not configured",
  queued: "Drive sync queued",
  synced: "Synced to Drive",
  failed: "Drive sync failed",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={status === "reviewed" ? "secondary" : status === "changes_requested" ? "destructive" : "outline"}>
      {STATUS_LABEL[status] ?? status}
    </Badge>
  );
}

export function SyncBadge({ status }: { status: string }) {
  return <Badge variant={status === "failed" ? "destructive" : "outline"}>{SYNC_LABEL[status] ?? status}</Badge>;
}

type Item = { workDate: string; status: string };

/** Recent updates (linking to each date) and the revisions of the one on screen. */
export function History({ recent, revisions }: { recent: Item[]; revisions: { id: string; createdAt: string; summary: string }[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <section aria-labelledby="recent-h" className="grid gap-1.5">
        <h2 id="recent-h" className="text-sm font-medium">Recent updates</h2>
        {recent.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet.</p> : null}
        <ul className="divide-y rounded-lg border text-sm">
          {recent.map((r) => (
            <li key={r.workDate} className="flex items-center justify-between px-3 py-2">
              <Link className="underline-offset-4 hover:underline" href={`/work-updates?date=${r.workDate}`}>
                {r.workDate}
              </Link>
              <StatusBadge status={r.status} />
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="rev-h" className="grid gap-1.5">
        <h2 id="rev-h" className="text-sm font-medium">Revisions for this date</h2>
        {revisions.length === 0 ? <p className="text-sm text-muted-foreground">No saved revisions.</p> : null}
        <ul className="divide-y rounded-lg border text-sm">
          {revisions.map((r) => (
            <li key={r.id} className="px-3 py-2">
              <time className="text-xs text-muted-foreground" dateTime={r.createdAt}>{new Date(r.createdAt).toUTCString()}</time>
              <p className="line-clamp-2">{r.summary || "(empty)"}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

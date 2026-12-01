import { Badge } from "@/components/ui/badge";

export type StatusKey = "not_submitted" | "pending" | "approved" | "rejected" | "changes_requested";

const LABELS: Record<StatusKey, string> = {
  not_submitted: "Not submitted",
  pending: "Pending approval",
  approved: "Approved",
  rejected: "Rejected",
  changes_requested: "Changes requested",
};
// Never red: red is for genuine unresolved exceptions (a rejection is resolved).
const CLASSES: Record<StatusKey, string> = {
  not_submitted: "border-border bg-background text-foreground",
  pending: "bg-blue-500/10 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300",
  approved: "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300",
  rejected: "bg-muted text-muted-foreground",
  changes_requested: "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
};

export function SubmissionStatus({ status, reason }: { status: StatusKey; reason?: string | null }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Badge variant="outline" className={CLASSES[status]} data-status={status}>{LABELS[status]}</Badge>
      {reason ? <span className="text-sm text-muted-foreground">{reason}</span> : null}
    </span>
  );
}

import { Badge } from "@/components/ui/badge";
import type { AccountStatus } from "@/lib/auth/guards";
import { STATUS_LABELS } from "@/lib/employees/labels";

// Never red: red is reserved for genuine unresolved exceptions (R§12).
const STATUS_CLASSES: Record<AccountStatus, string> = {
  invited: "border-border bg-background text-foreground",
  onboarding: "bg-blue-500/10 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300",
  active: "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300",
  suspended: "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
  archived: "bg-muted text-muted-foreground",
};

export function StatusBadge({ status }: { status: AccountStatus }) {
  return (
    <Badge variant="outline" className={STATUS_CLASSES[status]} data-status={status}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}

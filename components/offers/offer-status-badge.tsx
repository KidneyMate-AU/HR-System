import { Badge } from "@/components/ui/badge";
import type { OfferRow } from "@/lib/offers/queries";

const LABELS: Record<OfferRow["status"], string> = { draft: "Draft", issued: "Issued", accepted: "Accepted", declined: "Declined" };
// Never red: red is reserved for genuine unresolved exceptions.
const CLASSES: Record<OfferRow["status"], string> = {
  draft: "border-border bg-background text-foreground",
  issued: "bg-blue-500/10 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300",
  accepted: "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300",
  declined: "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
};

export function OfferStatusBadge({ status }: { status: OfferRow["status"] }) {
  return (
    <Badge variant="outline" className={CLASSES[status]} data-status={status}>
      {LABELS[status]}
    </Badge>
  );
}

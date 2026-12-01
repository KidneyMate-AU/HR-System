import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { DayStatus, HistoryRow } from "@/lib/attendance/queries";

const LABELS: Record<DayStatus, string> = {
  in_progress: "In progress", pending_review: "Pending review", approved: "Approved",
  rejected: "Rejected", incomplete: "Incomplete", correction_requested: "Correction requested",
};
// Red is reserved for genuine unresolved exceptions, so only "incomplete" gets amber attention; nothing here is red.
const CLASSES: Record<DayStatus, string> = {
  in_progress: "bg-blue-500/10 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300",
  pending_review: "bg-blue-500/10 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300",
  approved: "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300",
  rejected: "bg-muted text-muted-foreground",
  incomplete: "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
  correction_requested: "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
};

const hm = (min: number | null) => (min == null ? "—" : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`);
const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function HistoryTable({ rows }: { rows: HistoryRow[] }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No attendance recorded yet.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow><TableHead>Date</TableHead><TableHead>Net</TableHead><TableHead>Break</TableHead><TableHead>Status</TableHead><TableHead>Approval</TableHead></TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.workDate}>
            <TableCell>{label(r.workDate)}</TableCell>
            <TableCell className="tabular-nums">{hm(r.netMin)}</TableCell>
            <TableCell className="tabular-nums">{hm(r.breakMin)}</TableCell>
            <TableCell><Badge variant="outline" className={CLASSES[r.status]} data-status={r.status}>{LABELS[r.status]}</Badge></TableCell>
            <TableCell>{r.approvalMode === "auto" ? "Automatic" : r.approvalMode === "manual" ? "Manual" : "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

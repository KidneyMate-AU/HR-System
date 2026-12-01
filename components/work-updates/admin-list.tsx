import Link from "next/link";
import { StatusBadge, SyncBadge } from "./history";

export type AdminRow = { id: string; workDate: string; person: string; department: string; status: string; driveStatus: string };

export function AdminList({ rows, selectedId }: { rows: AdminRow[]; selectedId?: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No work updates match.</p>;
  return (
    <ul className="divide-y rounded-lg border text-sm">
      {rows.map((r) => (
        <li key={r.id} className={`flex flex-wrap items-center gap-2 px-3 py-2 ${r.id === selectedId ? "bg-muted/50" : ""}`}>
          <Link className="font-medium underline-offset-4 hover:underline" href={`?id=${r.id}`}>
            {r.person}
          </Link>
          <span className="text-muted-foreground">{r.department} · {r.workDate}</span>
          <span className="ml-auto flex gap-1.5">
            <StatusBadge status={r.status} />
            <SyncBadge status={r.driveStatus} />
          </span>
        </li>
      ))}
    </ul>
  );
}

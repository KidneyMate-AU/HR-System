"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { STATUS_LABEL } from "@/components/attendance/exception-row";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LiveRow } from "@/lib/attendance/admin-queries";
import { terms } from "@/lib/terms";

const STATE: Record<LiveRow["state"], string> = { working: "Working", on_break: "On break", off: "Clocked off", not_clocked_on: "Not clocked on" };

export function LiveTable({ rows }: { rows: LiveRow[] }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) router.refresh(); }, 30_000);
    return () => clearInterval(t);
  }, [router]);
  if (!rows.length) return <p className="text-sm text-muted-foreground">No active people yet.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow><TableHead>Name</TableHead><TableHead>Now</TableHead><TableHead>Clocked on</TableHead><TableHead>Break since</TableHead><TableHead>Today</TableHead></TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.employeeId}>
            <TableCell>
              <Link href={`/attendance/${r.employeeId}/${r.today}`} className="font-medium underline-offset-2 hover:underline">{r.name}</Link>{" "}
              <span className="text-xs text-muted-foreground">{terms(r.personType).person}</span>
            </TableCell>
            <TableCell>{STATE[r.state]}</TableCell>
            <TableCell>{r.clockOn ?? "-"}</TableCell>
            <TableCell>{r.breakSince ?? "-"}</TableCell>
            <TableCell>{r.dayStatus ? <Badge variant={r.dayStatus === "incomplete" ? "destructive" : "secondary"}>{STATUS_LABEL[r.dayStatus]}</Badge> : "-"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

import type { Metadata } from "next";
import { LiveTable } from "@/components/attendance/live-table";
import { requireAdmin } from "@/lib/auth/guards";
import { getLiveRows } from "@/lib/attendance/admin-queries";

export const metadata: Metadata = { title: "Attendance" };

export default async function AdminAttendancePage() {
  const user = await requireAdmin();
  const rows = await getLiveRows(user.displayTz);
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Attendance</h1>
      <p className="text-sm text-muted-foreground">Live view, refreshed every 30 seconds. Open a name to see or correct today.</p>
      <LiveTable rows={rows} />
    </div>
  );
}

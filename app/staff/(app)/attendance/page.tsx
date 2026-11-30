import type { Metadata } from "next";
import { HistoryTable } from "@/components/attendance/history-table";
import { PunchPanel } from "@/components/attendance/punch-panel";
import { getAttendanceHistory, getAttendanceSnapshot } from "@/lib/attendance/queries";
import { requireEmployee } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "Attendance" };

export default async function StaffAttendancePage() {
  const user = await requireEmployee();
  const [snap, history] = await Promise.all([getAttendanceSnapshot(user.id), getAttendanceHistory(user.id)]);
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Attendance</h1>
      <PunchPanel state={snap.state} netMs={snap.netMs} breakMs={snap.breakMs} outstanding={snap.outstanding} shiftDate={snap.workDate !== snap.today ? snap.workDate : undefined} />
      <section className="flex flex-col gap-2">
        <h2 className="text-base font-medium">Last 14 work dates</h2>
        <HistoryTable rows={history} />
      </section>
    </div>
  );
}

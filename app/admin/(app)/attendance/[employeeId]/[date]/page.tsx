import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DayDetail } from "@/components/attendance/day-detail";
import { ExceptionRow } from "@/components/attendance/exception-row";
import { getDayDetail } from "@/lib/attendance/admin-queries";
import { requireAdmin } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "Attendance day" };

export default async function AttendanceDayPage({ params }: { params: Promise<{ employeeId: string; date: string }> }) {
  const user = await requireAdmin();
  const { employeeId, date } = await params;
  const [y, m, d] = date.split("-").map(Number);
  const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(Date.UTC(y!, m! - 1, d!)).toISOString().slice(0, 10) === date;
  if (!real || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(employeeId)) notFound();
  const day = await getDayDetail(employeeId, date, user.displayTz);
  if (!day) notFound();
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Attendance day</h1>
      <ul>
        <ExceptionRow {...day} tz={user.displayTz}>
          <DayDetail day={day} tz={user.displayTz} />
        </ExceptionRow>
      </ul>
    </div>
  );
}

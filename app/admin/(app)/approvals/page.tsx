import type { Metadata } from "next";
import { DayDetail } from "@/components/attendance/day-detail";
import { ExceptionRow } from "@/components/attendance/exception-row";
import { ReviewList } from "@/components/availability/review-list";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import Link from "next/link";
import { STATUS_LABEL } from "@/components/attendance/exception-row";
import { getExceptionDays, getWaitingDays } from "@/lib/attendance/admin-queries";
import { requireAdmin } from "@/lib/auth/guards";
import { reviewAvailability } from "@/lib/availability/actions";
import { getPendingReviews } from "@/lib/availability/queries";

export const metadata: Metadata = { title: "Approvals" };

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireAdmin();
  const { tab } = await searchParams;
  const [{ days, capped }, waiting, reviews] = await Promise.all([getExceptionDays(user.displayTz), getWaitingDays(), getPendingReviews()]);
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Approvals</h1>
      <Tabs defaultValue={tab === "availability" ? "availability" : "attendance"}>
        <TabsList>
          <TabsTrigger value="attendance">Attendance exceptions ({days.length})</TabsTrigger>
          <TabsTrigger value="availability">Availability ({reviews.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="attendance" className="pt-2">
          {days.length === 0 ? <p className="text-sm text-muted-foreground">No attendance days need a decision.</p> : (
            <ul className="flex flex-col gap-3">
              {days.map((d) => (
                <ExceptionRow key={`${d.employeeId}${d.date}`} {...d} tz={user.displayTz} detailHref={`/attendance/${d.employeeId}/${d.date}`}>
                  <DayDetail day={d} tz={user.displayTz} />
                </ExceptionRow>
              ))}
            </ul>
          )}
          {capped ? <p className="pt-2 text-sm text-muted-foreground">Showing the oldest 100.</p> : null}
          <h2 className="pt-6 text-sm font-medium text-muted-foreground">Waiting on staff or rejected (last 30 days)</h2>
          {waiting.length === 0 ? <p className="pt-2 text-sm text-muted-foreground">None.</p> : (
            <ul className="mt-2 divide-y rounded-lg border">
              {waiting.map((w) => (
                <li key={`${w.employeeId}${w.date}`}>
                  <Link href={`/attendance/${w.employeeId}/${w.date}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted/50">
                    <span className="font-medium">{w.name}</span><span className="text-muted-foreground">{w.date}</span>
                    <span className="ml-auto text-muted-foreground">{STATUS_LABEL[w.status]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="availability" className="pt-2">
          <p className="pb-2 text-sm text-muted-foreground">Approved availability stays active until a new one is approved.</p>
          <ReviewList items={reviews} review={reviewAvailability} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

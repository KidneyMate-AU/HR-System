import type { Metadata } from "next";
import { DayDetail } from "@/components/attendance/day-detail";
import { ExceptionRow } from "@/components/attendance/exception-row";
import { ReviewList } from "@/components/availability/review-list";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getExceptionDays } from "@/lib/attendance/admin-queries";
import { requireAdmin } from "@/lib/auth/guards";
import { reviewAvailability } from "@/lib/availability/actions";
import { getPendingReviews } from "@/lib/availability/queries";

export const metadata: Metadata = { title: "Approvals" };

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireAdmin();
  const { tab } = await searchParams;
  const [days, reviews] = await Promise.all([getExceptionDays(user.displayTz), getPendingReviews()]);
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
        </TabsContent>
        <TabsContent value="availability" className="pt-2">
          <p className="pb-2 text-sm text-muted-foreground">Approved availability stays active until a new one is approved.</p>
          <ReviewList items={reviews} review={reviewAvailability} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

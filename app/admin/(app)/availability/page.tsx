import type { Metadata } from "next";
import { RequestPeriodDialog } from "@/components/availability/request-period-dialog";
import { ReviewList } from "@/components/availability/review-list";
import { requestAvailability, reviewAvailability } from "@/lib/availability/actions";
import { getPendingReviews } from "@/lib/availability/queries";
import { requireAdmin } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "Availability" };

export default async function AdminAvailabilityPage() {
  await requireAdmin();
  const items = await getPendingReviews();
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">Availability</h1>
        <RequestPeriodDialog request={requestAvailability} />
      </div>
      <p className="text-sm text-muted-foreground">Pending submissions. Approved availability stays active until a new one is approved.</p>
      <ReviewList items={items} review={reviewAvailability} />
    </div>
  );
}

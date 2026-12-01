import type { Metadata } from "next";
import { RequestPeriodDialog } from "@/components/availability/request-period-dialog";
import Link from "next/link";
import { requestAvailability } from "@/lib/availability/actions";
import { requireAdmin } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "Availability" };

export default async function AdminAvailabilityPage() {
  await requireAdmin();
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">Availability</h1>
        <RequestPeriodDialog request={requestAvailability} />
      </div>
      <p className="text-sm text-muted-foreground">
        Review submitted availability in <Link href="/approvals?tab=availability" className="underline">Approvals</Link>.
      </p>
    </div>
  );
}

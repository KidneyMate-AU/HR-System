"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTransition } from "react";
import { toast } from "sonner";
import { OfferStatusBadge } from "@/components/offers/offer-status-badge";
import { formatDateTime } from "@/components/offers/format";
import { Button } from "@/components/ui/button";
import type { createOfferDraft } from "@/lib/offers/actions";
import type { OfferRow } from "@/lib/offers/queries";

type Props = {
  employeeId: string;
  offers: OfferRow[];
  displayTz: string;
  createAction: typeof createOfferDraft;
};

export function OfferList({ employeeId, offers, displayTz, createAction }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function create() {
    startTransition(async () => {
      const res = await createAction(employeeId);
      if (res.ok && res.offerId) router.push(`/employees/${employeeId}/offers/${res.offerId}`);
      else if (!res.ok) toast.error(res.error);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium">Offer letters</h2>
        <Button type="button" onClick={create} disabled={pending}>
          New offer
        </Button>
      </div>
      {offers.length === 0 ? (
        <p className="text-sm text-muted-foreground">No offers yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {offers.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border p-3">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <OfferStatusBadge status={o.status} />
                  <span className="text-sm font-medium">
                    {o.currentVersionNo ? `Version ${o.currentVersionNo}` : "Not issued yet"}
                  </span>
                </div>
                <span className="text-xs text-muted-foreground">
                  {o.issuedAt ? `Issued ${formatDateTime(o.issuedAt, displayTz)}` : "Draft"}
                  {o.respondedAt && (o.status === "accepted" || o.status === "declined")
                    ? ` · ${o.status === "accepted" ? "Accepted" : "Declined"} ${formatDateTime(o.respondedAt, displayTz)}${
                        o.respondedVersionNo ? ` (version ${o.respondedVersionNo})` : ""
                      }`
                    : ""}
                </span>
              </div>
              <Link
                href={`/employees/${employeeId}/offers/${o.id}`}
                className="rounded-md px-2 py-1 text-sm underline-offset-4 hover:underline"
              >
                {o.status === "draft" ? "Edit" : o.status === "issued" ? "Edit or re-issue" : "View"}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

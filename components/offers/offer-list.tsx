"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { OfferStatusBadge } from "@/components/offers/offer-status-badge";
import { formatDateTime } from "@/components/offers/format";
import { Button } from "@/components/ui/button";
import type { createOfferDraft } from "@/lib/offers/actions";
import type { OfferRow } from "@/lib/offers/queries";
import { AGREEMENT_TYPE_LABELS, type AgreementType } from "@/lib/offers/types";

type Props = {
  employeeId: string;
  offers: OfferRow[];
  displayTz: string;
  createAction: typeof createOfferDraft;
  heading?: string;
  /** Contractors start from the contractor agreement, everyone else from an offer letter. */
  defaultType?: AgreementType;
};

export function OfferList({ employeeId, offers, displayTz, createAction, heading = "Offer letters", defaultType = "offer_letter" }: Props) {
  const [type, setType] = useState<AgreementType>(defaultType);
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function create() {
    startTransition(async () => {
      const res = await createAction(employeeId, undefined, type);
      if (res.ok && res.offerId) router.push(`/employees/${employeeId}/offers/${res.offerId}`);
      else if (!res.ok) toast.error(res.error);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium">{heading}</h2>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select
            aria-label="Agreement type"
            value={type}
            disabled={pending}
            onChange={(e) => setType(e.target.value as AgreementType)}
            className="h-8 min-w-0 max-w-full rounded-lg border border-input bg-transparent px-2 text-sm"
          >
            {(Object.keys(AGREEMENT_TYPE_LABELS) as AgreementType[]).map((t) => (
              <option key={t} value={t}>
                {AGREEMENT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
          <Button type="button" onClick={create} disabled={pending}>
            New offer
          </Button>
        </div>
      </div>
      {offers.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing here yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {offers.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border p-3">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <OfferStatusBadge status={o.status} />
                  <span className="text-sm">{o.title ?? AGREEMENT_TYPE_LABELS[o.agreementType]}</span>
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

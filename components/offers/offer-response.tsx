"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { formatDate } from "@/components/documents/format";
import { formatDateTime } from "@/components/offers/format";
import { OfferStatusBadge } from "@/components/offers/offer-status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { respondToOffer } from "@/lib/offers/actions";
import type { OfferRow } from "@/lib/offers/queries";

const linkClass = "rounded-md px-2 py-1 text-sm underline-offset-4 hover:underline";

type Props = {
  offer: OfferRow;
  displayTz: string;
  respondAction: typeof respondToOffer;
};

/** The employee's view of their offer: the latest PDF, its status, and Accept or Decline while it's open. */
export function OfferResponse({ offer, displayTz, respondAction }: Props) {
  const router = useRouter();
  const [dialog, setDialog] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const doc = offer.currentDocumentVersionId;

  function respond(accept: boolean) {
    setError(null);
    setDialog(null);
    startTransition(async () => {
      if (!offer.currentVersionId) return;
      const res = await respondAction(offer.id, offer.currentVersionId, accept);
      if (res.ok) {
        toast.success(accept ? "Offer accepted" : "Offer declined");
        router.refresh();
      } else {
        setError(res.error);
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <OfferStatusBadge status={offer.status} />
          <span className="text-sm font-medium">
            Offer letter{offer.currentVersionNo ? ` · Version ${offer.currentVersionNo}` : ""}
          </span>
          {offer.issuedAt ? (
            <span className="text-xs text-muted-foreground">Issued {formatDateTime(offer.issuedAt, displayTz)}</span>
          ) : null}
        </div>
        {doc ? (
          <div className="flex items-center gap-1">
            <a className={linkClass} href={`/api/documents/${doc}?disposition=inline`} target="_blank" rel="noreferrer">
              View offer
            </a>
            <a className={linkClass} href={`/api/documents/${doc}?disposition=attachment`}>
              Download
            </a>
          </div>
        ) : null}
      </div>

      {offer.status === "accepted" && offer.respondedAt ? (
        <p className="text-sm">You accepted this offer on {formatDate(offer.respondedAt, displayTz)}.</p>
      ) : null}
      {offer.status === "declined" && offer.respondedAt ? (
        <p className="text-sm">You declined this offer on {formatDate(offer.respondedAt, displayTz)}.</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {offer.status === "issued" ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => setDialog("accept")} disabled={pending}>
            Accept offer
          </Button>
          <Button type="button" variant="outline" onClick={() => setDialog("decline")} disabled={pending}>
            Decline offer
          </Button>
        </div>
      ) : null}

      <AlertDialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{dialog === "decline" ? "Decline offer" : "Accept offer"}</AlertDialogTitle>
            <AlertDialogDescription>
              {dialog === "decline"
                ? "You are declining version "
                : "You are accepting version "}
              {offer.currentVersionNo} of this offer. This can&apos;t be changed afterwards.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => respond(dialog === "accept")}>
              {dialog === "decline" ? "Decline offer" : "Accept offer"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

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
import { SignDialog } from "@/components/offers/sign-dialog";
import type { respondToOffer, signAndAcceptOffer } from "@/lib/offers/actions";
import type { OfferRow } from "@/lib/offers/queries";
import { AGREEMENT_TYPE_LABELS } from "@/lib/offers/types";

const linkClass = "rounded-md px-2 py-1 text-sm underline-offset-4 hover:underline";

type Props = {
  offer: OfferRow;
  displayTz: string;
  respondAction: typeof respondToOffer;
  signAction: typeof signAndAcceptOffer;
  /** The name the employee must type to sign. */
  legalName: string;
};

/** The employee's view of their offer: the latest PDF, its status, and Accept or Decline while it's open. */
export function OfferResponse({ offer, displayTz, respondAction, signAction, legalName }: Props) {
  const router = useRouter();
  const [dialog, setDialog] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const doc = offer.currentDocumentVersionId;
  const isOffer = offer.agreementType === "offer_letter";
  const noun = isOffer ? "offer" : "agreement";
  const title = offer.title ?? AGREEMENT_TYPE_LABELS[offer.agreementType];
  const checksum = offer.currentChecksum;

  function sign(typedName: string, signatureDataUrl: string) {
    setError(null);
    startTransition(async () => {
      if (!offer.currentVersionId) return;
      const res = await signAction(offer.id, offer.currentVersionId, typedName, signatureDataUrl);
      if (res.ok) {
        setDialog(null);
        toast.success(`${isOffer ? "Offer" : "Agreement"} signed and accepted`);
      } else {
        setError(res.error);
      }
      router.refresh();
    });
  }

  function respond(accept: boolean) {
    setError(null);
    setDialog(null);
    startTransition(async () => {
      if (!offer.currentVersionId) return;
      const res = await respondAction(offer.id, offer.currentVersionId, accept);
      if (res.ok) {
        toast.success(`${isOffer ? "Offer" : "Agreement"} ${accept ? "accepted" : "declined"}`);
        router.refresh();
      } else {
        setError(res.error);
        router.refresh();
      }
    });
  }

  return (
    <div data-agreement={offer.id} className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <OfferStatusBadge status={offer.status} />
          <span className="text-sm font-medium">
            {title}
            {offer.currentVersionNo ? ` · Version ${offer.currentVersionNo}` : ""}
          </span>
          {offer.issuedAt ? (
            <span className="text-xs text-muted-foreground">Issued {formatDateTime(offer.issuedAt, displayTz)}</span>
          ) : null}
        </div>
        {doc ? (
          <div className="flex items-center gap-1">
            <a className={linkClass} href={`/api/documents/${doc}?disposition=inline`} target="_blank" rel="noreferrer">
              View {noun}
            </a>
            <a className={linkClass} href={`/api/documents/${doc}?disposition=attachment`}>
              Download
            </a>
          </div>
        ) : null}
      </div>

      {checksum ? (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          Checksum <code className="font-mono">{checksum.slice(0, 12)}</code>
          <button
            type="button"
            className="rounded-md px-2 py-0.5 underline-offset-4 hover:underline"
            onClick={() => void navigator.clipboard?.writeText(checksum).then(() => toast.success("Checksum copied"), () => toast.error("Couldn't copy"))}
          >
            Copy
          </button>
        </p>
      ) : null}

      {offer.status === "accepted" && offer.respondedAt ? (
        <p className="text-sm">
          {offer.signature
            ? `Signed on ${formatDate(offer.signature.signedAt, displayTz)}.`
            : `You accepted this ${noun} on ${formatDate(offer.respondedAt, displayTz)}.`}
        </p>
      ) : null}
      {offer.status === "declined" && offer.respondedAt ? (
        <p className="text-sm">You declined this {noun} on {formatDate(offer.respondedAt, displayTz)}.</p>
      ) : null}
      {error && dialog !== "accept" ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {offer.status === "issued" ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => { setError(null); setDialog("accept"); }} disabled={pending}>
            Accept {noun}
          </Button>
          <Button type="button" variant="outline" onClick={() => setDialog("decline")} disabled={pending}>
            Decline {noun}
          </Button>
        </div>
      ) : null}

      {offer.signedDocumentVersionId ? (
        <a className={linkClass} href={`/api/documents/${offer.signedDocumentVersionId}?disposition=inline`} target="_blank" rel="noreferrer">
          View signed PDF
        </a>
      ) : offer.signature ? (
        <p className="text-xs text-muted-foreground">Your signed PDF is being prepared.</p>
      ) : null}

      <SignDialog
        open={dialog === "accept"}
        onOpenChange={(open) => !open && setDialog(null)}
        legalName={legalName}
        noun={noun}
        pending={pending}
        error={error}
        onSign={sign}
      />

      <AlertDialog open={dialog === "decline"} onOpenChange={(open) => !open && setDialog(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Decline {noun}</AlertDialogTitle>
            <AlertDialogDescription>
              You are declining version {offer.currentVersionNo} of this {noun}. This can&apos;t be changed afterwards.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => respond(false)}>Decline {noun}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

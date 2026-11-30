"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { LinkDeliveryNotice } from "@/components/employees/link-delivery-notice";
import { OfferPreview } from "@/components/offers/offer-preview";
import { OfferStatusBadge } from "@/components/offers/offer-status-badge";
import { formatDate } from "@/components/documents/format";
import { formatDateTime } from "@/components/offers/format";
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
import type { issueOffer, previewOffer, previewOfferPdf, saveOfferDraft } from "@/lib/offers/actions";
import type { OfferBlock } from "@/lib/offers/markdown";
import type { OfferRow } from "@/lib/offers/queries";

type Props = {
  employeeId: string;
  employeeName: string;
  offer: OfferRow;
  initialBody: string;
  initialBlocks: OfferBlock[];
  initialUnknown: string[];
  displayTz: string;
  saveAction: typeof saveOfferDraft;
  previewAction: typeof previewOffer;
  previewPdfAction: typeof previewOfferPdf;
  issueAction: typeof issueOffer;
};

export function OfferEditor({
  employeeId,
  employeeName,
  offer,
  initialBody,
  initialBlocks,
  initialUnknown,
  displayTz,
  saveAction,
  previewAction,
  previewPdfAction,
  issueAction,
}: Props) {
  const answered = offer.status === "accepted" || offer.status === "declined";
  const [body, setBody] = useState(initialBody);
  const [saved, setSaved] = useState(initialBody);
  const [blocks, setBlocks] = useState(initialBlocks);
  const [unknown, setUnknown] = useState(initialUnknown);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [issuedLink, setIssuedLink] = useState<string | null>(null);
  const [issuedReason, setIssuedReason] = useState<"not_configured" | "failed" | "no_address" | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const res = await previewAction(body, offer.id);
        if (!stale) {
          setBlocks(res.blocks);
          setUnknown(res.unknownFields);
        }
      } catch {
        // The preview is a convenience; keep the last good one.
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [body, offer.id, previewAction]);

  const dirty = body !== saved;

  function save() {
    setError(null);
    startTransition(async () => {
      const res = await saveAction(offer.id, body);
      if (res.ok) {
        setSaved(body);
        toast.success("Draft saved");
      } else setError(res.error);
    });
  }

  function previewPdf() {
    setError(null);
    // Open the tab inside the click so the browser doesn't block it, then point it at the PDF.
    const win = window.open("", "_blank");
    startTransition(async () => {
      const res = await previewPdfAction(body, offer.id);
      if (!res.ok || !res.pdfBase64) {
        win?.close();
        setError(res.ok ? "The preview couldn't be created." : res.error);
        return;
      }
      const bytes = Uint8Array.from(atob(res.pdfBase64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      if (win) win.location.href = url;
      else toast.error("Your browser blocked the preview tab. Allow pop-ups and try again.");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
  }

  function issue() {
    setError(null);
    setConfirmOpen(false);
    startTransition(async () => {
      const savedRes = dirty ? await saveAction(offer.id, body) : { ok: true as const };
      if (!savedRes.ok) {
        setError(savedRes.error);
        return;
      }
      setSaved(body);
      const res = await issueAction(offer.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (res.delivery?.emailed) toast.success(`Offer issued and emailed to ${employeeName}`);
      else {
        toast.success("Offer issued");
        setIssuedLink(res.delivery?.link ?? null);
        setIssuedReason(res.delivery?.reason);
        if (res.delivery?.reason === "failed") setError("The offer was issued, but the email couldn't be sent.");
      }
    });
  }

  const reissuing = offer.status === "issued";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Link href={`/employees/${employeeId}?tab=offers`} className="w-fit text-sm text-muted-foreground hover:text-foreground">
          {employeeName}
        </Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-xl font-semibold tracking-tight">Offer letter</h1>
          <OfferStatusBadge status={offer.status} />
          {offer.currentVersionNo ? (
            <span className="text-sm text-muted-foreground">
              Version {offer.currentVersionNo} issued {offer.issuedAt ? formatDateTime(offer.issuedAt, displayTz) : ""}
            </span>
          ) : null}
        </div>
        {answered && offer.respondedAt ? (
          <p className="text-sm text-muted-foreground">
            {offer.status === "accepted" ? "Accepted" : "Declined"} {formatDateTime(offer.respondedAt, displayTz)}. This offer
            can no longer be changed.
          </p>
        ) : null}
        {reissuing ? (
          <p className="text-sm text-muted-foreground">
            Issuing again creates version {(offer.currentVersionNo ?? 0) + 1}. Any response to the earlier version won&apos;t
            count; {employeeName} will be asked to review the new one.
          </p>
        ) : null}
      </div>

      {!answered ? (
        <p className="text-sm text-muted-foreground">
          Details were filled in from the employee&apos;s profile on {formatDate(offer.createdAt, displayTz)}. Edit the text if
          anything has changed.
        </p>
      ) : null}
      {unknown.length > 0 ? (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          Unknown merge {unknown.length === 1 ? "field" : "fields"}: {unknown.map((f) => `{{${f}}}`).join(", ")}. They will
          appear blank.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {issuedLink ? <LinkDeliveryNotice link={issuedLink} reason={issuedReason} /> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-2">
          <label htmlFor="offer-body" className="text-sm font-medium">
            Offer text
          </label>
          <textarea
            id="offer-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            readOnly={answered}
            maxLength={20000}
            spellCheck
            className="min-h-[28rem] w-full resize-y rounded-lg border bg-transparent p-3 font-mono text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          <p className="text-xs text-muted-foreground">
            Markdown: # headings, **bold**, *italic*, lists and --- rules. {body.length.toLocaleString("en-AU")} / 20,000
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Preview</span>
          <OfferPreview blocks={blocks} />
        </div>
      </div>

      {!answered ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={save} disabled={pending || !dirty}>
            Save draft
          </Button>
          <Button type="button" variant="outline" onClick={previewPdf} disabled={pending}>
            Preview PDF
          </Button>
          <Button type="button" onClick={() => setConfirmOpen(true)} disabled={pending || body.trim() === ""}>
            Issue offer
          </Button>
        </div>
      ) : null}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{reissuing ? "Issue a new version" : "Issue offer"}</AlertDialogTitle>
            <AlertDialogDescription>
              This creates the PDF, shares it with {employeeName} and emails it to them. They can then accept or decline it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={issue}>Issue offer</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

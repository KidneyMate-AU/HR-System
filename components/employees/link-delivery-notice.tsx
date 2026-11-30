"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** The exact label from the Phase 2 Global Constraints ("Email unavailable"). */
export const LINK_NOT_EMAILED_LABEL = "Email isn't configured — copy this link and send it privately.";

/** The label when email is configured but the send failed after the link was issued. */
export const LINK_EMAIL_FAILED_LABEL = "The email couldn't be sent — copy this link and send it privately.";

/** A one-time link the admin copies and sends themselves: email isn't configured, or the send failed. */
export function LinkDeliveryNotice({ link, reason }: { link: string; reason?: "not_configured" | "failed" | "no_address" }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link. Select it and copy it instead.");
    }
  }

  return (
    <div role="status" className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3">
      <p className="text-sm font-medium">{reason === "not_configured" || reason === undefined ? LINK_NOT_EMAILED_LABEL : LINK_EMAIL_FAILED_LABEL}</p>
      <div className="flex items-center gap-2">
        <Input
          readOnly
          value={link}
          aria-label="One-time link"
          className="font-mono text-xs"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button type="button" variant="outline" onClick={copy}>
          {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
          {copied ? "Copied" : "Copy link"}
        </Button>
      </div>
    </div>
  );
}

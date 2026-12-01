"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { uploadToSignedUrlWithProgress } from "@/components/documents/upload-file";
import { LinkDeliveryNotice } from "@/components/employees/link-delivery-notice";
import { CorrectionDialog, type CorrectableShift } from "@/components/attendance/correction-dialog";
import { Button } from "@/components/ui/button";
import {
  approveResetRequest, finalizeRequestAttachment, getRequestAttachmentUrl, prepareRequestAttachment, replyToRequest, resolveRequest,
} from "@/lib/requests/actions";
import type { RequestAttachment, RequestMessage, RequestRow } from "@/lib/requests/queries";
import { REQUEST_STATUS_LABELS, typeLabel } from "@/lib/requests/schema";
import type { SupportedTimeZone } from "@/lib/time/zones";
import { formatInZone, zoneShortLabel } from "@/lib/time/zones";
import { validateTaskFile } from "@/lib/tasks/schema";
import type { LinkDelivery } from "@/lib/employees/account-service";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.docx,.txt,.csv";
const when = (v: string) => new Date(v).toLocaleString("en-AU");
const claimed = (v: string | null, tz: SupportedTimeZone) => (v ? `${formatInZone(new Date(v), tz, "d MMM yyyy, HH:mm")} (${zoneShortLabel(tz)} time)` : "—");

export function RequestThread({
  request, messages, attachments, isAdmin, recorded,
}: {
  request: RequestRow; messages: RequestMessage[]; attachments: RequestAttachment[]; isAdmin: boolean;
  /** Admin only, attendance corrections: the shifts recorded for the request's work date. */
  recorded?: { shifts: CorrectableShift[]; tz: SupportedTimeZone };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [body, setBody] = useState("");
  const [delivery, setDelivery] = useState<LinkDelivery | null>(null);
  const [uploading, setUploading] = useState(false);
  const [corrected, setCorrected] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const closed = request.status === "resolved" || request.status === "rejected";

  function run(fn: () => Promise<{ ok: boolean; error?: string; delivery?: LinkDelivery }>, done?: () => void) {
    start(async () => {
      const res = await fn();
      if (!res.ok) return void toast.error(res.error ?? "Something went wrong.");
      if (res.delivery && !res.delivery.emailed) setDelivery(res.delivery);
      else if (res.delivery) toast.success("Reset link emailed.");
      done?.();
      router.refresh();
    });
  }

  async function upload(file: File) {
    const bad = validateTaskFile({ mimeType: file.type, sizeBytes: file.size });
    if (bad) return void toast.error(bad);
    setUploading(true);
    try {
      const prep = await prepareRequestAttachment({ requestId: request.id, fileName: file.name, mimeType: file.type, sizeBytes: file.size });
      if (!prep.ok || !prep.uploadUrl || !prep.pendingId) throw new Error(prep.ok ? "Something went wrong." : prep.error);
      await uploadToSignedUrlWithProgress(prep.uploadUrl, file, () => {});
      const done = await finalizeRequestAttachment(prep.pendingId);
      if (!done.ok) throw new Error(done.error);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function download(id: string) {
    const res = await getRequestAttachmentUrl(id);
    if (res.ok && res.url) window.location.assign(res.url);
    else toast.error(res.ok ? "Something went wrong." : res.error);
  }

  return (
    <section aria-label={`Request: ${request.subject}`} className="flex flex-col gap-4 rounded-lg border p-4">
      <div>
        <h2 className="text-base font-semibold">{request.subject}</h2>
        <p className="text-xs text-muted-foreground">
          {typeLabel(request.type, request.engagement)} · {REQUEST_STATUS_LABELS[request.status]}
          {isAdmin ? ` · ${request.employeeName}` : ""} · {when(request.createdAt)}
        </p>
        <p className="mt-2 whitespace-pre-wrap text-sm">{request.body}</p>
        {request.type === "attendance_correction" ? (
          <dl className="mt-2 grid grid-cols-2 gap-x-4 text-sm">
            <dt className="text-muted-foreground">Work date</dt><dd>{request.workDate ?? "—"}</dd>
            <dt className="text-muted-foreground">Claimed start</dt><dd>{claimed(request.requestedStart, request.employeeTz)}</dd>
            <dt className="text-muted-foreground">Claimed end</dt><dd>{claimed(request.requestedEnd, request.employeeTz)}</dd>
            <dt className="text-muted-foreground">Claimed minutes</dt><dd>{request.claimedMinutes ?? "—"}</dd>
          </dl>
        ) : null}
        {request.type === "attendance_correction" && recorded ? (
          <div className="mt-2 text-sm">
            <h3 className="text-muted-foreground">Recorded for {request.workDate} ({recorded.tz === "Asia/Dhaka" ? "Dhaka" : "Melbourne"} time)</h3>
            {recorded.shifts.length === 0 ? <p>No shifts recorded.</p> : (
              <ul>
                {recorded.shifts.map((s) => (
                  <li key={s.id}>
                    {formatInZone(new Date(s.clockOn), recorded.tz, "HH:mm")} to {s.clockOff ? formatInZone(new Date(s.clockOff), recorded.tz, "HH:mm") : "still open"}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
        {request.type === "availability_change" ? (
          <p className="mt-2 text-sm"><Link href="/availability" className="underline underline-offset-2">Go to Availability</Link></p>
        ) : null}
      </div>

      {isAdmin && request.type === "password_reset" && !closed ? (
        <Button size="sm" className="self-start" disabled={pending} onClick={() => run(() => approveResetRequest(request.id))}>
          Approve and send reset link
        </Button>
      ) : null}
      {isAdmin && request.type === "attendance_correction" && recorded && !closed ? (
        <div className="flex flex-wrap items-center gap-2">
          {recorded.shifts.length ? (
            <CorrectionDialog shifts={recorded.shifts} tz={recorded.tz} label="Apply correction"
              prefill={{ start: request.requestedStart, end: request.requestedEnd }} onApplied={() => { setCorrected(true); router.refresh(); }} />
          ) : null}
          {corrected ? (
            <>
              <span className="text-sm text-muted-foreground">Correction applied.</span>
              <Button size="sm" disabled={pending}
                onClick={() => run(() => resolveRequest(request.id, "resolved", body.trim() || "Your attendance has been corrected."), () => setBody(""))}>
                Resolve request
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      {delivery && !delivery.emailed ? <LinkDeliveryNotice link={delivery.link} reason={delivery.reason} /> : null}

      <div className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium">Attachments</h3>
        {attachments.length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : null}
        <ul className="flex flex-col gap-1 text-sm">
          {attachments.map((a) => (
            <li key={a.id}>
              <button type="button" className="underline underline-offset-2" onClick={() => download(a.id)}>{a.fileName}</button>{" "}
              <span className="text-xs text-muted-foreground">{Math.ceil(a.sizeBytes / 1024)} KB</span>
            </li>
          ))}
        </ul>
        {closed ? null : (
          <>
            <input ref={fileInput} type="file" accept={ACCEPT} disabled={uploading} aria-label="Attach a file"
              onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} className="text-sm" />
            <p className="text-xs text-muted-foreground">PDF, PNG, JPEG, Word, text or CSV, up to 10 MB.</p>
          </>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">Messages</h3>
        {messages.length === 0 ? <p className="text-sm text-muted-foreground">No replies yet.</p> : null}
        {messages.map((m) => (
          <div key={m.id} className="rounded-md bg-muted/50 p-2 text-sm">
            <div className="text-xs text-muted-foreground">{m.authorName} · {when(m.createdAt)}</div>
            <p className="whitespace-pre-wrap">{m.body}</p>
          </div>
        ))}
        {closed ? (
          <p className="text-sm text-muted-foreground">This request is {REQUEST_STATUS_LABELS[request.status].toLowerCase()}.</p>
        ) : (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (body.trim()) run(() => replyToRequest(request.id, body), () => setBody(""));
            }}
          >
            <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={10000} rows={3} aria-label="Message"
              placeholder={isAdmin ? "Reply, or write the final message" : "Reply"}
              className="rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm dark:bg-input/30" />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={pending || !body.trim()}>Reply</Button>
              {isAdmin ? (["resolved", "rejected"] as const).map((s) => (
                <Button key={s} type="button" size="sm" variant="outline" disabled={pending || !body.trim()}
                  onClick={() => run(() => resolveRequest(request.id, s, body), () => setBody(""))}>
                  {s === "resolved" ? "Resolve" : "Reject"}
                </Button>
              )) : null}
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

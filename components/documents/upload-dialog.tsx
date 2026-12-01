"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { uploadToSignedUrlWithProgress } from "@/components/documents/upload-file";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { finalizeDocumentUpload, prepareDocumentUpload } from "@/lib/documents/actions";
import { validateUpload } from "@/lib/documents/rules";
import { DOCUMENT_TYPE_LABELS } from "@/lib/employees/labels";

// Offer letters are created only by issuing an offer, and the finance types by their own flows;
// none is offered here unless the caller asks for it by name.
type DocumentType = Exclude<
  keyof typeof DOCUMENT_TYPE_LABELS,
  "offer_letter" | "invoice" | "service_statement" | "payment_confirmation" | "transfer_receipt" | "compliance_evidence" | "reimbursement_receipt"
>;
/** Whether a document of this type can be given new versions by hand. */
export const isUploadType = (t: string): t is DocumentType =>
  t !== "offer_letter" && !["invoice", "service_statement", "payment_confirmation", "transfer_receipt", "compliance_evidence", "reimbursement_receipt"].includes(t);
const OWN_FLOW_TYPES: readonly string[] = [
  "offer_letter", "signed_agreement", "invoice", "service_statement", "payment_confirmation",
  "transfer_receipt", "compliance_evidence", "reimbursement_receipt",
];

type Props = {
  employeeId: string;
  triggerLabel: string;
  triggerVariant?: "default" | "outline" | "ghost";
  /** Set when uploading a new version: the type and title are fixed. */
  existing?: { documentId: string; type: DocumentType; title: string };
  /** Limits the type choice; with one type the selector is hidden. */
  allowedTypes?: DocumentType[];
  /** Runs after the file is stored, with the new version's id (e.g. to link it to an agreement). */
  onUploaded?: (versionId: string) => Promise<{ ok: true } | { ok: false; error: string }>;
};

const ACCEPT = ".pdf,.docx,.png,.jpg,.jpeg";

export function UploadDialog({
  employeeId,
  triggerLabel,
  triggerVariant = "default",
  existing,
  allowedTypes,
  onUploaded,
}: Props) {
  const typeOptions = (Object.keys(DOCUMENT_TYPE_LABELS) as DocumentType[]).filter(
    (t) => (allowedTypes ? allowedTypes.includes(t) : !OWN_FLOW_TYPES.includes(t)),
  );
  const initialType = existing?.type ?? typeOptions[0] ?? "resume";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<DocumentType>(initialType);
  const [title, setTitle] = useState(existing?.title ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const busy = progress !== null;

  function reset() {
    setType(initialType);
    setTitle(existing?.title ?? "");
    setFile(null);
    setError(null);
    setProgress(null);
  }

  function pick(f: File | null) {
    setFile(f);
    setError(f ? validateUpload({ mimeType: f.type, sizeBytes: f.size, fileName: f.name }, "document") : null);
    if (f && !title.trim() && !existing) setTitle(f.name.replace(/\.[^.]+$/, "").slice(0, 120));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return setError("Choose a file to upload.");
    if (!title.trim()) return setError("Enter a title.");
    const invalid = validateUpload({ mimeType: file.type, sizeBytes: file.size, fileName: file.name }, "document");
    if (invalid) return setError(invalid);
    setError(null);
    setProgress(0);
    try {
      const prep = await prepareDocumentUpload({
        employeeId,
        documentId: existing?.documentId,
        type,
        title: title.trim(),
        mimeType: file.type,
        sizeBytes: file.size,
        fileName: file.name,
      });
      if (!prep.ok || !prep.uploadUrl || !prep.pendingId) {
        setError(prep.ok ? "Something went wrong. Please try again." : prep.error);
        setProgress(null);
        return;
      }
      await uploadToSignedUrlWithProgress(prep.uploadUrl, file, setProgress);
      const done = await finalizeDocumentUpload(prep.pendingId);
      if (!done.ok) {
        setError(done.error);
        setProgress(null);
        return;
      }
      if (onUploaded && done.versionId) {
        const linked = await onUploaded(done.versionId);
        if (!linked.ok) {
          setError(linked.error);
          setProgress(null);
          return;
        }
      }
      toast.success(existing ? "New version uploaded" : "Document uploaded");
      setOpen(false);
      reset();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setProgress(null);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger render={<Button variant={triggerVariant} size={existing ? "sm" : "default"} />}>
        {triggerLabel}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{existing ? "Upload new version" : "Upload document"}</DialogTitle>
            <DialogDescription>PDF, Word, PNG or JPEG, up to 10 MB.</DialogDescription>
          </DialogHeader>

          {existing || typeOptions.length < 2 ? null : (
            <div className="grid gap-1.5">
              <Label htmlFor="doc-type">Type</Label>
              <select
                id="doc-type"
                value={type}
                onChange={(e) => setType(e.target.value as DocumentType)}
                disabled={busy}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
              >
                {typeOptions.map((value) => (
                  <option key={value} value={value}>
                    {DOCUMENT_TYPE_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="doc-title">Title</Label>
            <Input
              id="doc-title"
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy || !!existing}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="doc-file">File</Label>
            <Input
              id="doc-file"
              ref={fileInput}
              type="file"
              accept={ACCEPT}
              disabled={busy}
              aria-invalid={!!error}
              onChange={(e) => pick(e.target.files?.[0] ?? null)}
            />
          </div>

          {busy ? (
            <div className="grid gap-1">
              <progress value={progress ?? 0} max={1} aria-label="Upload progress" className="h-2 w-full" />
              <span className="text-xs text-muted-foreground">Uploading… {Math.round((progress ?? 0) * 100)}%</span>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="submit" disabled={busy || !file}>
              {busy ? "Uploading…" : "Upload"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

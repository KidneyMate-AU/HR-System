"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { uploadToSignedUrlWithProgress } from "@/components/documents/upload-file";
import { Input } from "@/components/ui/input";
import { finalizeWorkUpdateAttachment, prepareWorkUpdateAttachment } from "@/lib/work-updates/actions";
import { validateAttachmentClient } from "@/lib/work-updates/rules";

export function AttachmentUploader({ workUpdateId, disabled }: { workUpdateId: string; disabled?: boolean }) {
  const router = useRouter();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    const invalid = validateAttachmentClient({ mimeType: file.type, sizeBytes: file.size, fileName: file.name });
    if (invalid) return setError(invalid);
    setError(null);
    setProgress(0);
    try {
      const prep = await prepareWorkUpdateAttachment({
        workUpdateId,
        mimeType: file.type,
        sizeBytes: file.size,
        fileName: file.name,
      });
      if (!prep.ok || !prep.uploadUrl || !prep.pendingId) throw new Error(prep.ok ? "Please try again." : prep.error);
      await uploadToSignedUrlWithProgress(prep.uploadUrl, file, setProgress);
      const done = await finalizeWorkUpdateAttachment(prep.pendingId);
      if (!done.ok) throw new Error(done.error);
      toast.success("File attached");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="grid gap-1.5">
      <label htmlFor="wu-file" className="text-sm font-medium">Attach a file</label>
      <Input
        id="wu-file"
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.docx,.txt,.csv"
        disabled={disabled || progress !== null}
        aria-invalid={!!error}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {progress !== null ? (
        <progress className="h-2 w-full" max={1} value={progress} aria-label="Upload progress" />
      ) : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <p className="text-xs text-muted-foreground">PDF, PNG, JPEG, Word, text or CSV, up to 10 MB each.</p>
    </div>
  );
}

"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { uploadToSignedUrlWithProgress } from "@/components/documents/upload-file";
import { Button } from "@/components/ui/button";
import { finalizeDocumentUpload } from "@/lib/documents/actions";
import { validateUpload } from "@/lib/documents/rules";
import { prepareLogoUpload, removeLogo } from "@/lib/settings/template-actions";

/** Upload, replace or remove the organisation logo. `logoPath` busts the image cache when it changes. */
export function LogoUpload({ logoPath }: { logoPath: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = progress !== null || removing;

  async function onPick(file: File | undefined) {
    if (!file) return;
    const invalid = validateUpload({ mimeType: file.type, sizeBytes: file.size, fileName: file.name }, "logo");
    if (invalid) return setError(invalid.replace("Photos", "Logos"));
    setError(null);
    setProgress(0);
    try {
      const prep = await prepareLogoUpload({ mimeType: file.type, sizeBytes: file.size, fileName: file.name });
      if (!prep.ok || !prep.uploadUrl || !prep.pendingId) {
        setError(prep.ok ? "Something went wrong. Please try again." : prep.error);
        return;
      }
      await uploadToSignedUrlWithProgress(prep.uploadUrl, file, setProgress);
      const done = await finalizeDocumentUpload(prep.pendingId);
      if (!done.ok) return setError(done.error);
      toast.success("Logo updated");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  }

  async function onRemove() {
    setError(null);
    setRemoving(true);
    try {
      const res = await removeLogo();
      if (!res.ok) return setError(res.error);
      toast.success("Logo removed");
      router.refresh();
    } finally {
      setRemoving(false);
    }
  }

  return (
    <section aria-labelledby="logo-heading" className="flex max-w-2xl flex-col gap-2 rounded-lg border p-4">
      <h2 id="logo-heading" className="text-sm font-semibold">
        Logo
      </h2>
      <p className="text-sm text-muted-foreground">
        Shown in the header and on offer PDFs. PNG or JPEG, up to 2 MB.
      </p>
      <div className="flex items-center gap-4">
        <div className="flex h-16 w-40 items-center justify-center rounded-md border bg-muted/30">
          {logoPath ? (
            // eslint-disable-next-line @next/next/no-img-element -- a signed redirect, not an optimisable static image
            <img
              src={`/api/org-logo?v=${encodeURIComponent(logoPath)}`}
              alt="Organisation logo"
              className="max-h-14 max-w-36 object-contain"
            />
          ) : (
            <span className="text-xs text-muted-foreground">No logo</span>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <input
            ref={input}
            type="file"
            accept=".png,.jpg,.jpeg"
            className="sr-only"
            aria-label="Choose a logo"
            onChange={(e) => void onPick(e.target.files?.[0])}
          />
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
              {progress !== null
                ? `Uploading… ${Math.round(progress * 100)}%`
                : logoPath
                  ? "Replace logo"
                  : "Upload logo"}
            </Button>
            {logoPath ? (
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void onRemove()}>
                {removing ? "Removing…" : "Remove"}
              </Button>
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

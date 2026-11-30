"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { uploadToSignedUrlWithProgress } from "@/components/documents/upload-file";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { finalizeDocumentUpload, prepareAvatarUpload } from "@/lib/documents/actions";
import { validateUpload } from "@/lib/documents/rules";

type Props = {
  employeeId: string;
  name: string;
  /** The stored avatar path, or null. Changing it busts the browser's image cache. */
  avatarPath: string | null;
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function AvatarUpload({ employeeId, name, avatarPath }: Props) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = progress !== null;

  async function onPick(file: File | undefined) {
    if (!file) return;
    const invalid = validateUpload({ mimeType: file.type, sizeBytes: file.size, fileName: file.name }, "avatar");
    if (invalid) return setError(invalid);
    setError(null);
    setProgress(0);
    try {
      const prep = await prepareAvatarUpload({
        employeeId,
        mimeType: file.type,
        sizeBytes: file.size,
        fileName: file.name,
      });
      if (!prep.ok || !prep.uploadUrl || !prep.pendingId) {
        setError(prep.ok ? "Something went wrong. Please try again." : prep.error);
        return;
      }
      await uploadToSignedUrlWithProgress(prep.uploadUrl, file, setProgress);
      const done = await finalizeDocumentUpload(prep.pendingId);
      if (!done.ok) {
        setError(done.error);
        return;
      }
      toast.success("Photo updated");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex items-center gap-3">
      <Avatar size="lg" className="size-14">
        {avatarPath ? (
          <AvatarImage src={`/api/avatars/${employeeId}?v=${encodeURIComponent(avatarPath)}`} alt="" />
        ) : null}
        <AvatarFallback>{initials(name)}</AvatarFallback>
      </Avatar>
      <div className="flex flex-col gap-1">
        <input
          ref={input}
          type="file"
          accept=".png,.jpg,.jpeg"
          className="sr-only"
          id={`avatar-${employeeId}`}
          aria-label="Choose a photo"
          onChange={(e) => void onPick(e.target.files?.[0])}
        />
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? `Uploading… ${Math.round((progress ?? 0) * 100)}%` : avatarPath ? "Change photo" : "Upload photo"}
        </Button>
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

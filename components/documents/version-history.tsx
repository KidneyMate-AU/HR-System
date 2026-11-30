"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { DocumentRow } from "@/lib/documents/queries";
import { formatDate, formatSize } from "@/components/documents/format";

export function VersionHistory({ document, displayTz }: { document: DocumentRow; displayTz: string }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="ghost" size="sm" />}>History</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{document.title}</DialogTitle>
          <DialogDescription>Every version is kept. The newest is the current one.</DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2">
          {document.versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2">
              <div className="flex flex-col">
                <span className="font-medium">
                  Version {v.versionNo}
                  {v.id === document.current?.id ? " (current)" : ""}
                </span>
                <span className="text-xs text-muted-foreground">
                  {formatDate(v.createdAt, displayTz)} · {formatSize(v.sizeBytes)}
                </span>
              </div>
              <div className="flex gap-1">
                <a
                  className="rounded-md px-2 py-1 text-sm underline-offset-4 hover:underline"
                  href={`/api/documents/${v.id}?disposition=inline`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Preview
                </a>
                <a
                  className="rounded-md px-2 py-1 text-sm underline-offset-4 hover:underline"
                  href={`/api/documents/${v.id}?disposition=attachment`}
                >
                  Download
                </a>
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

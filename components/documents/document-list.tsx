"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { formatDate } from "@/components/documents/format";
import { isUploadType, UploadDialog } from "@/components/documents/upload-dialog";
import { VersionHistory } from "@/components/documents/version-history";
import { setDocumentVisibility } from "@/lib/documents/actions";
import type { DocumentRow } from "@/lib/documents/queries";
import { DOCUMENT_TYPE_LABELS } from "@/lib/employees/labels";
import { cn } from "@/lib/utils";

type Props = {
  documents: DocumentRow[];
  mode: "admin" | "staff";
  employeeId: string;
  displayTz: string;
};

const linkClass = "rounded-md px-2 py-1 text-sm underline-offset-4 hover:underline";

export function DocumentList({ documents, mode, employeeId, displayTz }: Props) {
  if (documents.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {mode === "admin" ? "No documents yet." : "No documents have been shared with you yet."}
      </p>
    );
  }
  const groups = (Object.keys(DOCUMENT_TYPE_LABELS) as DocumentRow["type"][])
    .map((type) => ({ type, items: documents.filter((d) => d.type === type) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="flex flex-col gap-5">
      {groups.map((g) => (
        <section key={g.type} aria-label={DOCUMENT_TYPE_LABELS[g.type]} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{DOCUMENT_TYPE_LABELS[g.type]}</h3>
          <ul className="flex flex-col gap-2">
            {g.items.map((d) => (
              <DocumentItem key={d.id} doc={d} mode={mode} employeeId={employeeId} displayTz={displayTz} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function DocumentItem({ doc, mode, employeeId, displayTz }: { doc: DocumentRow } & Omit<Props, "documents">) {
  const current = doc.current;
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border p-3">
      <div className="flex min-w-0 flex-col">
        <span className="break-words font-medium">{doc.title}</span>
        <span className="text-xs text-muted-foreground">
          {current ? `Version ${current.versionNo} · Uploaded ${formatDate(current.createdAt, displayTz)}` : "No file"}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {mode === "admin" && doc.type !== "offer_letter" ? <VisibilitySwitch doc={doc} /> : null}
        {current ? (
          <>
            <a className={linkClass} href={`/api/documents/${current.id}?disposition=inline`} target="_blank" rel="noreferrer">
              Preview
            </a>
            <a className={linkClass} href={`/api/documents/${current.id}?disposition=attachment`}>
              Download
            </a>
          </>
        ) : null}
        {mode === "admin" ? (
          <>
            {isUploadType(doc.type) ? (
              <UploadDialog
                employeeId={employeeId}
                triggerLabel="Upload new version"
                triggerVariant="ghost"
                existing={{ documentId: doc.id, type: doc.type, title: doc.title }}
              />
            ) : null}
            <VersionHistory document={doc} displayTz={displayTz} />
          </>
        ) : null}
      </div>
    </li>
  );
}

function VisibilitySwitch({ doc }: { doc: DocumentRow }) {
  const [on, setOn] = useState(doc.visibleToEmployee);
  const [pending, startTransition] = useTransition();
  function toggle() {
    const next = !on;
    setOn(next);
    startTransition(async () => {
      const res = await setDocumentVisibility(doc.id, next);
      if (!res.ok) {
        setOn(!next);
        toast.error(res.error);
      }
    });
  }
  return (
    <label className="mr-2 flex items-center gap-2 text-xs text-muted-foreground">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`Visible to employee: ${doc.title}`}
        disabled={pending}
        onClick={toggle}
        className={cn(
          "relative h-5 w-9 shrink-0 rounded-full border transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
          on ? "border-primary bg-primary" : "border-input bg-muted",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-3.5 rounded-full bg-background transition-transform",
            on && "translate-x-4",
          )}
        />
      </button>
      Visible to employee
    </label>
  );
}

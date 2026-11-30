"use client";

import { formatDate } from "@/components/documents/format";
import { UploadDialog } from "@/components/documents/upload-dialog";
import { Button } from "@/components/ui/button";
import type { DocumentRow } from "@/lib/documents/queries";

type Props = {
  employeeId: string;
  documents: DocumentRow[];
  displayTz: string;
  onBack: () => void;
  onNext: () => void;
};

export function hasResume(documents: DocumentRow[]): boolean {
  return documents.some((d) => d.type === "resume" && d.current !== null);
}

export function DocumentsStep({ employeeId, documents, displayTz, onBack, onNext }: Props) {
  const resumes = documents.filter((d) => d.type === "resume");
  const others = documents.filter((d) => d.type === "other");
  const ready = hasResume(documents);

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="onb-resume" className="flex flex-col gap-2">
        <h2 id="onb-resume" className="text-sm font-medium">
          Resume <span aria-hidden>*</span>
        </h2>
        <p className="text-sm text-muted-foreground">PDF, Word, PNG or JPEG, up to 10 MB.</p>
        <FileList items={resumes} displayTz={displayTz} empty="No resume uploaded yet." />
        <div>
          <UploadDialog
            employeeId={employeeId}
            allowedTypes={["resume"]}
            triggerLabel={resumes.length ? "Upload another resume" : "Upload resume"}
            triggerVariant={resumes.length ? "outline" : "default"}
          />
        </div>
      </section>
      <section aria-labelledby="onb-other" className="flex flex-col gap-2">
        <h2 id="onb-other" className="text-sm font-medium">
          Other supporting documents <span className="font-normal text-muted-foreground">(optional)</span>
        </h2>
        <FileList items={others} displayTz={displayTz} empty="Nothing added." />
        <div>
          <UploadDialog
            employeeId={employeeId}
            allowedTypes={["other"]}
            triggerLabel="Add supporting document"
            triggerVariant="outline"
          />
        </div>
      </section>
      {ready ? null : (
        <p role="status" className="text-sm text-muted-foreground">
          Upload your resume to continue.
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button type="button" disabled={!ready} onClick={onNext}>
          Continue
        </Button>
      </div>
    </div>
  );
}

function FileList({ items, displayTz, empty }: { items: DocumentRow[]; displayTz: string; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((d) => (
        <li key={d.id} className="flex flex-col rounded-lg border p-3 text-sm">
          <span className="break-words font-medium">{d.title}</span>
          <span className="text-xs text-muted-foreground">
            {d.current ? `Uploaded ${formatDate(d.current.createdAt, displayTz)}` : "No file"}
          </span>
        </li>
      ))}
    </ul>
  );
}

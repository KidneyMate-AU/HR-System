"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/auth/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OfferTemplatesSection, type OfferTemplateView } from "@/components/settings/offer-templates-section";

export type EmailTemplateKey = "account_activation" | "password_reset" | "offer_letter_issued" | "agreement_issued";

export type EmailTemplateView = {
  key: EmailTemplateKey;
  title: string;
  description: string;
  subject: string;
  bodyMd: string;
  fields: string[];
};

type Props = {
  templates: EmailTemplateView[];
  updateAction: (key: EmailTemplateKey, subject: string, bodyMd: string) => Promise<ActionResult>;
  resetAction: (key: EmailTemplateKey) => Promise<ActionResult>;
  offer: {
    templates: OfferTemplateView[];
    fields: readonly string[];
    saveAction: (id: string | null, name: string, bodyMd: string) => Promise<ActionResult>;
    setDefaultAction: (id: string) => Promise<ActionResult>;
    previewAction: React.ComponentProps<typeof OfferTemplatesSection>["previewAction"];
  };
};

function TemplateCard({ template, updateAction, resetAction }: { template: EmailTemplateView } & Pick<Props, "updateAction" | "resetAction">) {
  const [subject, setSubject] = useState(template.subject);
  const [body, setBody] = useState(template.bodyMd);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const subjectId = `tpl-${template.key}-subject`;
  const bodyId = `tpl-${template.key}-body`;
  const dirty = subject !== template.subject || body !== template.bodyMd;

  function save() {
    setError(null);
    startTransition(async () => {
      const res = await updateAction(template.key, subject, body);
      if (res.ok) toast.success("Template saved");
      else setError(res.error);
    });
  }

  function reset() {
    setError(null);
    startTransition(async () => {
      const res = await resetAction(template.key);
      if (!res.ok) return setError(res.error);
      toast.success("Template reset to default");
    });
  }

  return (
    <section aria-labelledby={`tpl-${template.key}`} className="flex flex-col gap-3 rounded-lg border p-4">
      <div>
        <h3 id={`tpl-${template.key}`} className="text-sm font-semibold">
          {template.title}
        </h3>
        <p className="text-sm text-muted-foreground">{template.description}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={subjectId}>Subject</Label>
        <Input id={subjectId} value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={bodyId}>Body</Label>
        <textarea
          id={bodyId}
          value={body}
          maxLength={10000}
          rows={8}
          onChange={(e) => setBody(e.target.value)}
          className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span>Available fields:</span>
        {template.fields.map((f) => (
          <Badge key={f} variant="secondary" className="font-mono">{`{{${f}}}`}</Badge>
        ))}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={pending || !dirty} onClick={save}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={reset}>
          Reset to default
        </Button>
      </div>
    </section>
  );
}

export function TemplatesTab({ templates, updateAction, resetAction, offer }: Props) {
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <OfferTemplatesSection {...offer} />
      <h2 className="text-sm font-medium text-muted-foreground">Email templates</h2>
      {templates.map((t) => (
        // Remounts with fresh values after a save or reset revalidates the page.
        <TemplateCard
          key={`${t.key}:${t.subject}:${t.bodyMd}`}
          template={t}
          updateAction={updateAction}
          resetAction={resetAction}
        />
      ))}
    </div>
  );
}

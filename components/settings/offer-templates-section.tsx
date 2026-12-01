"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/auth/actions";
import type { OfferBlock } from "@/lib/offers/markdown";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AGREEMENT_TYPE_LABELS, type AgreementType } from "@/lib/offers/types";

export type OfferTemplateView = { id: string; name: string; bodyMd: string; isDefault: boolean; agreementType: AgreementType };

type Props = {
  templates: OfferTemplateView[];
  fields: readonly string[];
  saveAction: (id: string | null, name: string, bodyMd: string, agreementType?: AgreementType) => Promise<ActionResult>;
  setDefaultAction: (id: string) => Promise<ActionResult>;
  previewAction: (bodyMd: string) => Promise<{ blocks: OfferBlock[]; unknownFields: string[] }>;
};

function TemplateForm({
  template,
  fields,
  saveAction,
  previewAction,
  onClose,
}: { template: OfferTemplateView | null; onClose: () => void } & Pick<Props, "fields" | "saveAction" | "previewAction">) {
  const [name, setName] = useState(template?.name ?? "");
  const [body, setBody] = useState(template?.bodyMd ?? "");
  const [agreementType, setAgreementType] = useState<AgreementType>(template?.agreementType ?? "offer_letter");
  const [error, setError] = useState<string | null>(null);
  const [unknown, setUnknown] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  // Debounced check for fields that don't exist, so the warning shows before saving.
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      previewAction(body)
        .then((r) => {
          if (!cancelled) setUnknown(r.unknownFields);
        })
        .catch(() => {
          if (!cancelled) setUnknown([]);
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [body, previewAction]);

  const valid = name.trim().length >= 1 && name.length <= 120 && body.trim().length >= 1 && body.length <= 20000;

  function save() {
    setError(null);
    startTransition(async () => {
      const res = await saveAction(template?.id ?? null, name, body, agreementType);
      if (!res.ok) return setError(res.error);
      toast.success(template ? "Template saved" : "Template created");
      onClose();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="offer-tpl-name">Name</Label>
        <Input id="offer-tpl-name" value={name} maxLength={120} disabled={pending} onChange={(e) => setName(e.target.value)} />
      </div>
      {template ? null : (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="offer-tpl-type">Agreement type</Label>
          <select
            id="offer-tpl-type"
            value={agreementType}
            disabled={pending}
            onChange={(e) => setAgreementType(e.target.value as AgreementType)}
            className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm"
          >
            {(Object.keys(AGREEMENT_TYPE_LABELS) as AgreementType[]).map((t) => (
              <option key={t} value={t}>
                {AGREEMENT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="offer-tpl-body">Body</Label>
        <textarea
          id="offer-tpl-body"
          value={body}
          maxLength={20000}
          rows={14}
          disabled={pending}
          onChange={(e) => setBody(e.target.value)}
          className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 font-mono text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span>Available fields:</span>
        {fields.map((f) => (
          <Badge key={f} variant="secondary" className="font-mono">{`{{${f}}}`}</Badge>
        ))}
      </div>
      {unknown.length > 0 ? (
        <p role="status" className="text-sm text-amber-700 dark:text-amber-400">
          Unknown {unknown.length === 1 ? "field" : "fields"}: {unknown.map((f) => `{{${f}}}`).join(", ")}. Remove{" "}
          {unknown.length === 1 ? "it" : "them"} before saving.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" disabled={pending || !valid} onClick={save}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </div>
  );
}

export function OfferTemplatesSection({ templates, fields, saveAction, setDefaultAction, previewAction }: Props) {
  const [editing, setEditing] = useState<{ template: OfferTemplateView | null } | null>(null);
  const [confirming, setConfirming] = useState<OfferTemplateView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function makeDefault() {
    if (!confirming) return;
    const target = confirming;
    setError(null);
    startTransition(async () => {
      const res = await setDefaultAction(target.id);
      if (!res.ok) return setError(res.error);
      toast.success(`"${target.name}" is now the default`);
      setConfirming(null);
    });
  }

  return (
    <section aria-labelledby="offer-templates-heading" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="offer-templates-heading" className="text-sm font-medium text-muted-foreground">
          Offer templates
        </h2>
        <Button type="button" size="sm" disabled={pending} onClick={() => setEditing({ template: null })}>
          New template
        </Button>
      </div>
      {templates.length === 0 ? (
        <p className="text-sm text-muted-foreground">No offer templates yet.</p>
      ) : (
        (Object.keys(AGREEMENT_TYPE_LABELS) as AgreementType[])
          .map((type) => ({ type, group: templates.filter((t) => t.agreementType === type) }))
          .filter((g) => g.group.length > 0)
          .map(({ type, group }) => (
            <div key={type} className="flex flex-col gap-1.5">
              <h3 className="text-xs font-medium text-muted-foreground">{AGREEMENT_TYPE_LABELS[type]}</h3>
            <ul className="flex flex-col divide-y rounded-lg border">
              {group.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{t.name}</span>
                    {t.isDefault ? <Badge>Default</Badge> : null}
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setEditing({ template: t })}>
                      Edit
                    </Button>
                    {t.isDefault ? null : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => {
                          setError(null);
                          setConfirming(t);
                        }}
                      >
                        Set as default
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            </div>
          ))
      )}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing?.template ? "Edit offer template" : "New offer template"}</DialogTitle>
            <DialogDescription>Offers already issued keep the text they were issued with.</DialogDescription>
          </DialogHeader>
          {editing ? (
            <TemplateForm
              key={editing.template?.id ?? "new"}
              template={editing.template}
              fields={fields}
              saveAction={saveAction}
              previewAction={previewAction}
              onClose={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirming !== null} onOpenChange={(o) => !o && !pending && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change the default template?</AlertDialogTitle>
            <AlertDialogDescription>
              New offers will start from &ldquo;{confirming?.name}&rdquo;. Existing offers are not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={pending} onClick={makeDefault}>
              {pending ? "Saving…" : "Set as default"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

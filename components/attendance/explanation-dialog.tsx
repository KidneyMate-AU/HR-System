"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { explain } from "@/lib/attendance/actions";

export type ExplainTarget = { shiftId: string; kind: "clock_on" | "clock_off" };

export function ExplanationDialog({ target, onClose }: { target: ExplainTarget | null; onClose: () => void }) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>{target ? <Body key={`${target.shiftId}-${target.kind}`} target={target} onClose={onClose} /> : null}</DialogContent>
    </Dialog>
  );
}

function Body({ target, onClose }: { target: ExplainTarget; onClose: () => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const verb = target.kind === "clock_on" ? "on" : "off";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await explain({ ...target, text });
      if (!res.ok) return setError(res.error);
      toast.success("Reason saved.");
      onClose();
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Explain your clock {verb}</DialogTitle>
        <DialogDescription>You are clocking {verb} outside your approved availability. Please provide a reason.</DialogDescription>
      </DialogHeader>
      <textarea
        aria-label="Reason" value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={1000} required autoFocus
        className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
      />
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Not now</Button>
        <Button type="submit" disabled={pending || !text.trim()}>{pending ? "Saving…" : "Save reason"}</Button>
      </DialogFooter>
    </form>
  );
}

"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/auth/actions";

export function RequestPeriodDialog({ request }: { request: (input: unknown) => Promise<ActionResult> }) {
  const [open, setOpen] = useState(false);
  const [periodStart, setPeriodStart] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const result = await request({ periodStart, message });
      if (result.ok) {
        toast.success("Availability requested");
        setOpen(false);
        setPeriodStart("");
        setMessage("");
      } else toast.error(result.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" />}>Request availability</DialogTrigger>
      <DialogContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Request availability</DialogTitle>
            <DialogDescription>Asks everyone for a 14-day period. They see it on their Availability page.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="req-start">First day of the 14 days</Label>
            <Input id="req-start" type="date" required value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} disabled={pending} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="req-message">Message (optional)</Label>
            <Input id="req-message" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} disabled={pending} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending || !periodStart}>{pending ? "Requesting…" : "Send request"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

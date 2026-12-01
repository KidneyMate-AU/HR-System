"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { EngagementType } from "@/lib/terms";
import { createRequest } from "@/lib/requests/actions";
import { REQUEST_TYPES, typeLabel, type RequestInput } from "@/lib/requests/schema";

const field = "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30";

/** `zone`: the requester's display zone label; claimed times are entered in it. */
export function NewRequestForm({ zone, engagement }: { zone: string; engagement: EngagementType }) {
  const router = useRouter();
  const [type, setType] = useState<RequestInput["type"]>("general");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const s = (k: string) => String(f.get(k) ?? "");
    start(async () => {
      const res = await createRequest({
        type, subject: s("subject"), body: s("body"), workDate: s("workDate"),
        requestedStart: s("requestedStart"), requestedEnd: s("requestedEnd"), claimedMinutes: s("claimedMinutes"),
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        return void toast.error(res.error);
      }
      setErrors({});
      form.reset();
      router.push(`/requests?id=${res.id}`);
      router.refresh();
    });
  }
  const err = (k: string) => (errors[k] ? <p className="text-xs text-destructive">{errors[k]}</p> : null);
  const correction = type === "attendance_correction";

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-lg border p-4" aria-label="New request">
      <h2 className="text-base font-semibold">New request</h2>
      <label className="flex flex-col gap-1 text-sm">Type
        <select value={type} onChange={(e) => setType(e.target.value as RequestInput["type"])} className={field}>
          {REQUEST_TYPES.map((t) => <option key={t} value={t}>{typeLabel(t, engagement)}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">Subject
        <input name="subject" maxLength={160} required className={field} />{err("subject")}
      </label>
      {correction ? (
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-sm">Work date<input type="date" name="workDate" className={field} />{err("workDate")}</label>
          <label className="flex flex-col gap-1 text-sm">Minutes worked<input type="number" min={0} max={1440} name="claimedMinutes" className={field} />{err("claimedMinutes")}</label>
          <label className="flex flex-col gap-1 text-sm">Start ({zone} time)<input type="datetime-local" name="requestedStart" className={field} />{err("requestedStart")}</label>
          <label className="flex flex-col gap-1 text-sm">End ({zone} time)<input type="datetime-local" name="requestedEnd" className={field} />{err("requestedEnd")}</label>
        </div>
      ) : null}
      <label className="flex flex-col gap-1 text-sm">Details
        <textarea name="body" rows={4} maxLength={10000} required
          className="rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm dark:bg-input/30" />{err("body")}
      </label>
      <Button type="submit" size="sm" disabled={pending} className="self-start">Send request</Button>
    </form>
  );
}

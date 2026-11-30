"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { GlobeIcon } from "lucide-react";
import { toast } from "sonner";
import { setDisplayTimeZone } from "@/lib/settings/actions";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SUPPORTED_TIMEZONES, type SupportedTimeZone } from "@/lib/time/zones";

const ITEMS = SUPPORTED_TIMEZONES.map((z) => ({ value: z.id, label: z.label }));

/** The signed-in user's display time zone; saves on change. */
export function TimezoneSelect({ value }: { value: SupportedTimeZone }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function onChange(next: string | null) {
    if (!next || next === value) return;
    startTransition(async () => {
      const result = await setDisplayTimeZone(next);
      if (result.ok) {
        toast.success("Time zone updated");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <Select items={ITEMS} value={value} onValueChange={onChange} disabled={pending}>
      <SelectTrigger size="sm" aria-label="Display time zone" className="text-muted-foreground">
        <GlobeIcon aria-hidden className="size-3.5" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ITEMS.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

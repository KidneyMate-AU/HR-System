"use client";

import { GlobeIcon } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SUPPORTED_TIMEZONES, type SupportedTimeZone } from "@/lib/time/zones";

const ITEMS = SUPPORTED_TIMEZONES.map((z) => ({ value: z.id, label: z.label }));

/** The user's display time zone. Read-only until changing it is wired to a server action. */
export function TimezoneSelect({ value }: { value: SupportedTimeZone }) {
  return (
    <Select items={ITEMS} value={value} readOnly>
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

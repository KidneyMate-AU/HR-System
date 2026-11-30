import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

export const SUPPORTED_TIMEZONES = [
  { id: "Asia/Dhaka", label: "Bangladesh (Dhaka)", shortLabel: "Dhaka" },
  { id: "Australia/Melbourne", label: "Melbourne", shortLabel: "Melbourne" },
] as const;

export type SupportedTimeZone = (typeof SUPPORTED_TIMEZONES)[number]["id"];

export function isSupportedTimeZone(v: unknown): v is SupportedTimeZone {
  return SUPPORTED_TIMEZONES.some((z) => z.id === v);
}

/** The city name shown next to a clock, e.g. "Dhaka". */
export function zoneShortLabel(tz: SupportedTimeZone): string {
  return SUPPORTED_TIMEZONES.find((z) => z.id === tz)?.shortLabel ?? tz;
}

/** Formats an instant as wall-clock time in the given supported time zone. */
export function formatInZone(instant: Date, tz: SupportedTimeZone, pattern: string): string {
  return format(new TZDate(instant.getTime(), tz), pattern);
}

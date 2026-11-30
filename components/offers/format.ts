export function formatDateTime(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleString("en-AU", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

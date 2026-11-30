import type { z } from "zod";

/** A #RRGGBB colour. Shared by the settings schema, branding and (as SQL) the org_settings check. */
export const HEX_COLOUR = /^#[0-9A-Fa-f]{6}$/;

/** The first message for each top-level field, keyed by field name ("form" when there is no path). */
export function fieldErrorsOf(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

import "server-only";
import { cache } from "react";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { HEX_COLOUR } from "@/lib/validation";

export const DEFAULT_BRAND_ACCENT = "#0F6E7A";
export const DEFAULT_ORG_NAME = "KidneyMate";

export type Branding = { orgName: string; brandAccent: string; logoPath: string | null };

/** Only a #RRGGBB value may reach the inline style; anything else falls back. */
export function safeBrandAccent(value: unknown): string {
  return typeof value === "string" && HEX_COLOUR.test(value) ? value : DEFAULT_BRAND_ACCENT;
}

/** White or near-black text, whichever reads better on the accent (WCAG relative luminance). */
export function brandForeground(hex: string): string {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  const onWhite = 1.05 / (l + 0.05);
  const onDark = (l + 0.05) / 0.05;
  return onWhite >= onDark ? "#ffffff" : "#111111";
}

export function safeOrgName(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_ORG_NAME;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 120 ? trimmed : DEFAULT_ORG_NAME;
}

/**
 * Org name and brand accent for page chrome. Signed-out pages need these too and
 * RLS hides org_settings from anon, so this reads the two public-facing columns
 * with the service-role client. Cached per request.
 */
export const getBranding = cache(async (): Promise<Branding> => {
  try {
    const { data } = await createAdminSupabase()
      .from("org_settings")
      .select("org_name, brand_accent, logo_path")
      .limit(1)
      .maybeSingle();
    return {
      orgName: safeOrgName(data?.org_name),
      brandAccent: safeBrandAccent(data?.brand_accent),
      logoPath: data?.logo_path ?? null,
    };
  } catch {
    return { orgName: DEFAULT_ORG_NAME, brandAccent: DEFAULT_BRAND_ACCENT, logoPath: null };
  }
});

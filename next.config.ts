import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

function isLegacyServiceRoleKey(key: string): boolean {
  const [, payload] = key.split(".");
  if (!payload) return false;

  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString())?.role === "service_role";
  } catch {
    return false;
  }
}

export default function config(phase: string): NextConfig {
  if (phase === PHASE_PRODUCTION_BUILD) {
    const publicKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
    if (publicKey && (publicKey.startsWith("sb_secret_") || isLegacyServiceRoleKey(publicKey))) {
      throw new Error(
        "NEXT_PUBLIC_SUPABASE_ANON_KEY contains a privileged credential. Use a Supabase publishable key or legacy anon key instead.",
      );
    }
  }

  return nextConfig;
}

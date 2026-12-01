import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";
import { afterEach, describe, expect, it, vi } from "vitest";
import config from "../../next.config";

function legacyKey(role: string) {
  const payload = Buffer.from(JSON.stringify({ role })).toString("base64url");
  return `test-header.${payload}.test-signature`;
}

describe("Supabase build configuration", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("rejects modern secret keys and legacy service-role keys in the public variable", () => {
    for (const publicKey of ["sb_secret_test-placeholder", legacyKey("service_role")]) {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", publicKey);
      expect(() => config(PHASE_PRODUCTION_BUILD)).toThrow(
        /^NEXT_PUBLIC_SUPABASE_ANON_KEY contains a privileged credential\. Use a Supabase publishable key or legacy anon key instead\.$/,
      );
    }
  });

  it("allows publishable keys and legacy anon keys", () => {
    for (const publicKey of ["sb_publishable_test-placeholder", legacyKey("anon")]) {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", publicKey);
      expect(() => config(PHASE_PRODUCTION_BUILD)).not.toThrow();
    }
  });

  it("does not require a build-time variable at server startup", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", undefined);
    expect(() => config(PHASE_PRODUCTION_SERVER)).not.toThrow();
  });
});

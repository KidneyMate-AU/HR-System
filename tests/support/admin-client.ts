import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Secret, TOTP } from "otpauth";
import type { Database } from "@/lib/database.types";

const TOTP_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";

async function signInOnce(): Promise<{ client: SupabaseClient<Database>; id: string }> {
  const client = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } = await client.auth.signInWithPassword({
    email: "admin@kidneymate.test",
    password: "DevAdminPassword!1",
  });
  if (error) throw error;
  const { data: factors, error: factorError } = await client.auth.mfa.listFactors();
  if (factorError) throw factorError;
  const factorId = factors.totp[0]?.id;
  if (!factorId) throw new Error("seed admin has no verified TOTP factor");
  const code = new TOTP({ secret: Secret.fromBase32(TOTP_SECRET), algorithm: "SHA1", digits: 6, period: 30 }).generate();
  const { error: mfaError } = await client.auth.mfa.challengeAndVerify({ factorId, code });
  if (mfaError) throw mfaError;
  return { client, id: data.user.id };
}

/**
 * The seeded admin signed in at aal2: a client whose RLS and audit actor are the admin's own.
 * Test files run in parallel and each signs in and verifies the same secret, so the auth
 * server can briefly refuse; the whole sign-in is retried rather than flaking.
 */
export async function seededAdminClient(): Promise<{ client: SupabaseClient<Database>; id: string }> {
  let last: unknown;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await signInOnce();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1) + Math.random() * 400));
    }
  }
  throw last;
}

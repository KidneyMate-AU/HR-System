import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createAdminSupabase } from "@/lib/supabase/admin";

export type TokenKind = "activation" | "password_reset";

export const TOKEN_TTL: Record<TokenKind, number> = {
  activation: 72 * 3600 * 1000,
  password_reset: 3600 * 1000,
};

export const INVALID_LINK_MESSAGE =
  "This link is invalid or has expired. Ask your administrator for a new one.";

export type TokenCheck = { ok: true; tokenId: string; userId: string } | { ok: false };

/** sha256 hex of the raw token; only this is ever stored. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Issue a fresh single-use token. Earlier unused tokens of the same user and kind are
 * superseded first (marked used), since a partial unique index allows only one live one.
 */
export async function issueToken(
  userId: string,
  kind: TokenKind,
  createdBy: string,
): Promise<{ token: string; expiresAt: Date }> {
  const db = createAdminSupabase();
  const now = new Date();

  const { error: supersedeError } = await db
    .from("auth_tokens")
    .update({ used_at: now.toISOString() })
    .eq("user_id", userId)
    .eq("kind", kind)
    .is("used_at", null);
  if (supersedeError) throw new Error(`Could not supersede earlier tokens: ${supersedeError.message}`);

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + TOKEN_TTL[kind]);
  const { error } = await db.from("auth_tokens").insert({
    user_id: userId,
    kind,
    token_hash: hashToken(token),
    expires_at: expiresAt.toISOString(),
    created_by: createdBy,
  });
  if (error) throw new Error(`Could not issue token: ${error.message}`);
  return { token, expiresAt };
}

/** Validate a token without consuming it. */
export async function checkToken(token: string, kind: TokenKind): Promise<TokenCheck> {
  const db = createAdminSupabase();
  const { data, error } = await db
    .from("auth_tokens")
    .select("id,user_id,kind,expires_at,used_at")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (error || !data) return { ok: false };
  if (data.kind !== kind || data.used_at !== null) return { ok: false };
  if (new Date(data.expires_at).getTime() <= Date.now()) return { ok: false };
  return { ok: true, tokenId: data.id as string, userId: data.user_id as string };
}

/** Atomically consume a token; true only for the single caller that wins. */
export async function consumeToken(tokenId: string): Promise<boolean> {
  const db = createAdminSupabase();
  const { data, error } = await db
    .from("auth_tokens")
    .update({ used_at: new Date().toISOString() })
    .eq("id", tokenId)
    .is("used_at", null)
    .select("id");
  if (error) throw new Error(`Could not consume token: ${error.message}`);
  return (data?.length ?? 0) === 1;
}

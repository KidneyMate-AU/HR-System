import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkToken, consumeToken, hashToken, issueToken } from "@/lib/tokens/tokens";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
let userId: string;

beforeAll(async () => {
  const tag = randomUUID().slice(0, 8);
  const { data, error } = await db.auth.admin.createUser({
    email: `zztok.${tag}@kidneymate.test`,
    password: `Tok-${randomUUID()}`,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("no user");
  userId = data.user.id;
  const { error: e2 } = await db.from("app_users").insert({
    id: userId,
    role: "employee",
    username: `ZZTok${tag}`,
    full_name: "ZZ Token Fixture",
    status: "invited",
  });
  if (e2) throw e2;
});

afterAll(async () => {
  if (!userId) return;
  await db.from("auth_tokens").delete().eq("user_id", userId);
  await db.from("app_users").delete().eq("id", userId);
  await db.auth.admin.deleteUser(userId);
});

describe("tokens", () => {
  it("issues a token that checks ok", async () => {
    const { token, expiresAt } = await issueToken(userId, "activation", userId);
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
    const res = await checkToken(token, "activation");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.userId).toBe(userId);
  });

  it("consumes once, then fails check", async () => {
    const { token } = await issueToken(userId, "password_reset", userId);
    const res = await checkToken(token, "password_reset");
    if (!res.ok) throw new Error("expected ok");
    expect(await consumeToken(res.tokenId)).toBe(true);
    expect(await consumeToken(res.tokenId)).toBe(false);
    expect(await checkToken(token, "password_reset")).toEqual({ ok: false });
  });

  it("supersedes the earlier token when issuing again", async () => {
    const first = await issueToken(userId, "activation", userId);
    const second = await issueToken(userId, "activation", userId);
    expect(await checkToken(first.token, "activation")).toEqual({ ok: false });
    expect((await checkToken(second.token, "activation")).ok).toBe(true);
  });

  it("rejects an expired token", async () => {
    const { token } = await issueToken(userId, "activation", userId);
    await db
      .from("auth_tokens")
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq("token_hash", hashToken(token));
    expect(await checkToken(token, "activation")).toEqual({ ok: false });
  });

  it("rejects the wrong kind", async () => {
    const { token } = await issueToken(userId, "activation", userId);
    expect(await checkToken(token, "password_reset")).toEqual({ ok: false });
  });

  it("never stores the raw token", async () => {
    const { token } = await issueToken(userId, "activation", userId);
    const { count } = await db
      .from("auth_tokens")
      .select("id", { count: "exact", head: true })
      .eq("token_hash", token);
    expect(count).toBe(0);
  });
});

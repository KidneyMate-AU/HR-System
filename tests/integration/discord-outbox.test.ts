import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { drainOutbox } from "@/lib/outbox/drain";
import { clearWebhook, saveWebhook } from "@/lib/discord/webhooks";
import { seededAdminClient } from "../support/admin-client";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
const tag = randomUUID().slice(0, 8);
const WEBHOOK = "https://discord.com/api/webhooks/123456/secret-token_x";
const DID = String(Math.floor(Math.random() * 1e15) + 1e15);
let userId: string;
let adminId: string;
const fetchMock = vi.fn();

const outbox = async (extra: Record<string, string> = {}) => {
  let q = db.from("outbound_messages").select("id, status, attempts, last_error_code, channel").eq("to_user", userId);
  for (const [k, v] of Object.entries(extra)) q = q.eq(k, v);
  return (await q).data ?? [];
};
const mine = () => fetchMock.mock.calls.filter(([, init]) => String(init.body).includes(`<@${DID}>`));

beforeAll(async () => {
  adminId = (await seededAdminClient()).id;
  delete process.env.RESEND_API_KEY;
  const { data: dept } = await db.from("departments").select("id").limit(1).single();
  const res = await createEmployeeRecord(
    db,
    { fullName: `Dc ${tag}`, email: `zzdo.${tag}@kidneymate.test`, employeeCode: `ZO-${tag}`.toUpperCase(), jobTitle: "T", departmentId: dept!.id, startDate: "2026-12-01" },
    adminId,
  );
  if (!res.ok) throw new Error(res.error);
  userId = res.employeeId;
  await db.from("app_users").update({ status: "active", discord_user_id: DID, discord_linked_at: new Date().toISOString() }).eq("id", userId);
  await saveWebhook("tasks", WEBHOOK, adminId);
});
// Only Discord calls are mocked: supabase-js itself uses the global fetch.
const realFetch = globalThis.fetch;
const drain = async () => {
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) =>
    String(url).startsWith("https://discord.com/") ? fetchMock(url, init) : realFetch(url, init),
  );
  try {
    return await drainOutbox();
  } finally {
    vi.unstubAllGlobals();
  }
};
afterEach(() => fetchMock.mockReset());
afterAll(async () => {
  await clearWebhook("tasks");
  await db.from("outbound_messages").delete().eq("to_user", userId);
  await db.from("notifications").delete().eq("user_id", userId);
  await db.from("employees").delete().eq("id", userId);
  await db.from("app_users").delete().eq("id", userId);
  await db.auth.admin.deleteUser(userId);
});

describe("discord outbox", () => {
  it("sends one POST with the fixed message, retries a 429 and fails a 404; email rows stay queued", async () => {
    await db.from("outbound_messages").insert({ to_user: userId, template_key: "password_reset", payload: {}, dedupe_key: `e:${tag}` });
    await db.rpc("notify", { p_user: userId, p_kind: "task_assigned", p_title: "Confidential title", p_link: "/tasks", p_dedupe: `t1:${tag}` });

    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await drain();
    expect(mine()).toHaveLength(1);
    const [url, init] = mine()[0]!;
    expect(url).toBe(WEBHOOK);
    const body = JSON.parse(init.body);
    expect(body.content).toBe(`New task assigned <@${DID}> — ${process.env.NEXT_PUBLIC_STAFF_ORIGIN?.replace(/\/+$/, "")}/tasks`);
    expect(body.allowed_mentions).toEqual({ users: [DID] });
    expect(init.body).not.toContain("Confidential");
    expect((await outbox({ channel: "discord" }))[0]).toMatchObject({ status: "sent", attempts: 1 });

    // 429: still queued, pushed into the future.
    await db.rpc("notify", { p_user: userId, p_kind: "task_due", p_title: "x", p_link: "/tasks", p_dedupe: `t2:${tag}` });
    fetchMock.mockResolvedValue(new Response(null, { status: 429 }));
    await drain();
    const retry = (await outbox({ channel: "discord", status: "queued" }))[0]!;
    expect(retry).toMatchObject({ attempts: 1, last_error_code: "discord_429" });
    await drain();
    expect(mine()).toHaveLength(2); // the 429 attempt only; not due again yet

    // 404: failed at once.
    await db.rpc("notify", { p_user: userId, p_kind: "task_overdue", p_title: "x", p_link: "/tasks", p_dedupe: `t3:${tag}` });
    fetchMock.mockResolvedValue(new Response(null, { status: 404 }));
    await drain();
    const failed = await outbox({ channel: "discord", status: "failed" });
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ last_error_code: "webhook_invalid", attempts: 1 });

    expect(await outbox({ channel: "email", status: "queued" })).toHaveLength(1);
  });
});

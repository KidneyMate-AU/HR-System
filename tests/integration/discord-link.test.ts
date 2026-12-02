import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployeeRecord } from "@/lib/employees/account-service";
import { clearDiscordLink, LINKED_ELSEWHERE, recordDiscordLink } from "@/lib/discord/link-service";
import { seededAdminClient } from "../support/admin-client";
import { localServiceClient } from "../support/local-supabase";

const db = localServiceClient();
const tag = randomUUID().slice(0, 8);
const created: string[] = [];
const discordUser = (id: string, did: string) => ({ id, identities: [{ provider: "discord", id: did, identity_data: { provider_id: did } }] });

async function employee(suffix: string, adminId: string) {
  const { data: dept } = await db.from("departments").select("id").limit(1).single();
  const res = await createEmployeeRecord(
    db,
    { fullName: `Disc ${suffix}`, email: `zzdisc.${tag}.${suffix}@kidneymate.test`, employeeCode: `ZD-${tag}-${suffix}`.toUpperCase().slice(0, 20), jobTitle: "T", departmentId: dept!.id, startDate: "2026-12-01" },
    adminId,
  );
  if (!res.ok) throw new Error(res.error);
  created.push(res.employeeId);
  await db.from("app_users").update({ status: "active" }).eq("id", res.employeeId);
  return res.employeeId;
}
const row = async (id: string) => (await db.from("app_users").select("discord_user_id, discord_linked_at").eq("id", id).single()).data!;

let adminId: string;
beforeAll(async () => {
  adminId = (await seededAdminClient()).id;
});
afterAll(async () => {
  for (const id of created) {
    await db.from("employees").delete().eq("id", id);
    await db.from("app_users").delete().eq("id", id);
    await db.auth.admin.deleteUser(id);
  }
});

describe("discord link", () => {
  it("stores the id from the user's Discord identity, refuses a second account, and unlinks", async () => {
    const a = await employee("a", adminId);
    const b = await employee("b", adminId);
    const did = `d${tag}`;
    expect(await recordDiscordLink(db, a, discordUser(a, did))).toEqual({ ok: true });
    const linked = await row(a);
    expect(linked.discord_user_id).toBe(did);
    expect(linked.discord_linked_at).not.toBeNull();

    expect(await recordDiscordLink(db, b, discordUser(b, did))).toEqual({ ok: false, error: LINKED_ELSEWHERE });
    expect((await row(b)).discord_user_id).toBeNull();
    expect((await recordDiscordLink(db, a, discordUser(b, did))).ok).toBe(false); // wrong user

    expect(await clearDiscordLink(db, a)).toEqual({ ok: true });
    expect(await row(a)).toEqual({ discord_user_id: null, discord_linked_at: null });
  });
});

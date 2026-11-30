import { afterEach, describe, expect, it } from "vitest";
import { createAdminAccount } from "@/lib/admin/bootstrap";
import { localServiceClient } from "../support/local-supabase";

const client = localServiceClient();
const created: string[] = [];

afterEach(async () => {
  while (created.length) {
    const id = created.pop()!;
    await client.from("app_users").delete().eq("id", id);
    await client.auth.admin.deleteUser(id);
  }
});

const rand = () => Math.random().toString(36).slice(2, 10);

describe("createAdminAccount", () => {
  it("creates an active admin with a generated username", async () => {
    const res = await createAdminAccount(client, {
      email: `second.admin+${rand()}@kidneymate.test`,
      fullName: "Second Admin",
      password: "Correct-Horse-Battery-9",
    });
    created.push(res.userId);
    expect(res.username.startsWith("SecondAdmin")).toBe(true);
    const { data } = await client
      .from("app_users")
      .select("role,status,username")
      .eq("id", res.userId)
      .single();
    expect(data).toMatchObject({ role: "admin", status: "active", username: res.username });
  });

  it("rejects a short password", async () => {
    await expect(
      createAdminAccount(client, {
        email: `a+${rand()}@kidneymate.test`,
        fullName: "Second Admin",
        password: "short",
      }),
    ).rejects.toThrow(/at least 14 characters/);
  });

  it("rejects a password containing the name", async () => {
    await expect(
      createAdminAccount(client, {
        email: `a+${rand()}@kidneymate.test`,
        fullName: "Second Admin",
        password: "SecondAdminPassword1",
      }),
    ).rejects.toThrow(/must not contain your name/);
  });
});

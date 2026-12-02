import { describe, expect, it } from "vitest";
import { discordIdentityId, discordSignInDecision, safeNextPath } from "@/lib/discord/identity";

const user = (id = "111") => ({ identities: [{ provider: "email" }, { provider: "discord", id, identity_data: { provider_id: id } }] });
const app = (over = {}) => ({ role: "employee", status: "active", discord_user_id: "111", discord_linked_at: "2026-12-01T00:00:00Z", ...over });

describe("discordSignInDecision", () => {
  it("allows a linked active or onboarding employee", () => {
    expect(discordSignInDecision(user(), app())).toBe("allow");
    expect(discordSignInDecision(user(), app({ status: "onboarding" }))).toBe("allow");
  });
  it("denies a different Discord id", () => expect(discordSignInDecision(user("222"), app())).toBe("deny"));
  it("denies when not linked on purpose (linked_at null) or id unset", () => {
    expect(discordSignInDecision(user(), app({ discord_linked_at: null }))).toBe("deny");
    expect(discordSignInDecision(user(), app({ discord_user_id: null, discord_linked_at: null }))).toBe("deny");
  });
  it.each(["suspended", "archived", "invited"])("denies %s", (status) => {
    expect(discordSignInDecision(user(), app({ status }))).toBe("deny");
  });
  it("denies an admin", () => expect(discordSignInDecision(user(), app({ role: "admin" }))).toBe("deny"));
  it("denies with no Discord identity or no app row", () => {
    expect(discordSignInDecision({ identities: [{ provider: "email" }] }, app())).toBe("deny");
    expect(discordSignInDecision(user(), null)).toBe("deny");
  });
  it("falls back to the identity id", () => {
    expect(discordIdentityId({ identities: [{ provider: "discord", id: "9" }] })).toBe("9");
  });
});

describe("safeNextPath", () => {
  it("keeps same-site paths only", () => {
    expect(safeNextPath("/tasks?x=1")).toBe("/tasks?x=1");
    for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "evil", null, ""]) expect(safeNextPath(bad)).toBe("/");
  });
});

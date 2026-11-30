import { describe, expect, it } from "vitest";
import { hashToken, INVALID_LINK_MESSAGE, TOKEN_TTL } from "@/lib/tokens/tokens";

describe("tokens", () => {
  it("hashes with sha256 hex", () => {
    expect(hashToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("has the agreed TTLs and message", () => {
    expect(TOKEN_TTL).toEqual({ activation: 72 * 3600 * 1000, password_reset: 3600 * 1000 });
    expect(INVALID_LINK_MESSAGE).toBe("This link is invalid or has expired. Ask your administrator for a new one.");
  });
});

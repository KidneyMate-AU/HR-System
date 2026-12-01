import { beforeAll, describe, expect, it } from "vitest";
import { open, seal } from "@/lib/crypto/secret-box";

beforeAll(() => {
  process.env.APP_ENCRYPTION_KEY = "unit-test-key-".padEnd(40, "x");
});

describe("secret box", () => {
  it("round-trips", () => {
    const box = seal("refresh-token", "google-oauth");
    expect(box).not.toContain("refresh-token");
    expect(open(box, "google-oauth")).toBe("refresh-token");
  });
  it("uses a fresh iv each time", () => {
    expect(seal("a", "google-oauth")).not.toBe(seal("a", "google-oauth"));
  });
  it("detects tampering and a wrong info string", () => {
    const raw = Buffer.from(seal("secret", "google-oauth"), "base64url");
    raw[raw.length - 1]! ^= 1;
    expect(() => open(raw.toString("base64url"), "google-oauth")).toThrow();
    expect(() => open(seal("secret", "google-oauth"), "other")).toThrow();
  });
});

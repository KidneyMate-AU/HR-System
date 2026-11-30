import { describe, expect, it } from "vitest";
import { generateUsername } from "@/lib/auth/username";

describe("generateUsername", () => {
  it("joins name parts", () => {
    expect(generateUsername("John Smith", new Set())).toBe("JohnSmith");
  });
  it("trims and removes whitespace, preserving case", () => {
    expect(generateUsername("  john   smith ", new Set())).toBe("johnsmith");
  });
  it("appends 2 on case-insensitive collision", () => {
    expect(generateUsername("John Smith", new Set(["johnsmith"]))).toBe("JohnSmith2");
  });
  it("increments to the next free suffix", () => {
    expect(generateUsername("John Smith", new Set(["johnsmith", "johnsmith2"]))).toBe("JohnSmith3");
  });
  it("strips diacritics and non-alphanumerics", () => {
    expect(generateUsername("Zoë O'Brien-Ali", new Set())).toBe("ZoeOBrienAli");
  });
  it("throws when nothing usable remains", () => {
    expect(() => generateUsername("   ", new Set())).toThrow("Full name must contain letters or digits");
  });
});

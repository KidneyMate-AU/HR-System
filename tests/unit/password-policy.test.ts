import { describe, expect, it } from "vitest";
import { passwordProblems } from "@/lib/auth/password-policy";

describe("passwordProblems", () => {
  it("requires at least 12 characters", () => {
    expect(passwordProblems("short", "JohnSmith")).toContain("Use at least 12 characters.");
    expect(passwordProblems("a".repeat(11), "JohnSmith")).toContain("Use at least 12 characters.");
    expect(passwordProblems("a".repeat(12), "JohnSmith")).toEqual([]);
  });

  it("allows at most 72 bytes of UTF-8 (the bcrypt limit), checked before anything is spent", () => {
    expect(passwordProblems("a".repeat(72), "JohnSmith")).toEqual([]);
    expect(passwordProblems("a".repeat(73), "JohnSmith")).toEqual(["Use no more than 72 characters."]);
    // 30 three-byte characters are 90 bytes.
    expect(passwordProblems("€".repeat(30), "JohnSmith")).toEqual(["Use no more than 72 characters."]);
    expect(passwordProblems("€".repeat(24), "JohnSmith")).toEqual([]);
  });

  it("refuses a password containing the username, in any case", () => {
    expect(passwordProblems("JohnSmithIsGreat1", "JohnSmith")).toContain("Don't include your username.");
    expect(passwordProblems("my-johnsmith-pass", "JohnSmith")).toContain("Don't include your username.");
    expect(passwordProblems("MY-JOHNSMITH-PASS", "johnsmith")).toContain("Don't include your username.");
  });

  it("accepts a long passphrase", () => {
    expect(passwordProblems("correct horse battery", "JohnSmith")).toEqual([]);
  });

  it("lists every problem", () => {
    expect(passwordProblems("JohnSmith", "JohnSmith")).toEqual([
      "Use at least 12 characters.",
      "Don't include your username.",
    ]);
  });

  it("ignores an empty username", () => {
    expect(passwordProblems("correct horse battery", "")).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { assertLocalSupabaseUrl } from "../support/local-supabase";

describe("assertLocalSupabaseUrl", () => {
  it.each(["http://127.0.0.1:55321", "http://localhost:55321", "http://localhost"])("allows %s", (url) => {
    expect(assertLocalSupabaseUrl(url)).toBe(url);
  });
  it.each([
    "https://abcd1234.supabase.co",
    "http://127.0.0.1.example.com:55321",
    "http://localhost.evil.test",
    "http://[::1]:55321",
  ])("refuses %s", (url) => {
    expect(() => assertLocalSupabaseUrl(url)).toThrow(/Refusing to run tests/);
  });
  it("refuses a missing or malformed URL", () => {
    expect(() => assertLocalSupabaseUrl(undefined)).toThrow(/not set/);
    expect(() => assertLocalSupabaseUrl("not a url")).toThrow(/not a valid URL/);
  });
});

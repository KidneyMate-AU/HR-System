import { describe, expect, it } from "vitest";
import { applyAuthResponseHeaders } from "@/lib/supabase/response-headers";

describe("applyAuthResponseHeaders", () => {
  it("sets every header @supabase/ssr supplies, replacing existing values", () => {
    const target = new Headers({ "cache-control": "public, max-age=3600", "x-other": "kept" });
    applyAuthResponseHeaders(target, {
      "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
      Expires: "0",
      Pragma: "no-cache",
    });
    expect(target.get("cache-control")).toBe("private, no-cache, no-store, must-revalidate, max-age=0");
    expect(target.get("expires")).toBe("0");
    expect(target.get("pragma")).toBe("no-cache");
    expect(target.get("x-other")).toBe("kept");
  });
  it("changes nothing for an empty header set", () => {
    const target = new Headers({ "cache-control": "no-store" });
    applyAuthResponseHeaders(target, {});
    expect([...target.entries()]).toEqual([["cache-control", "no-store"]]);
  });
});

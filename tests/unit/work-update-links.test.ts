import { describe, expect, it } from "vitest";
import { buildFolderPath } from "@/lib/drive/folders";
import { parseLinks } from "@/lib/work-updates/links";

describe("folder path", () => {
  it("builds the documented layout", () => {
    expect(
      buildFolderPath({ workDate: "2026-12-01", department: "Development", fullName: "John Smith", code: "EMP001" }),
    ).toBe("Work Updates/2026/December/Development/John Smith - EMP001/2026-12-01");
  });
  it("keeps slashes out of names", () => {
    expect(buildFolderPath({ workDate: "2026-01-05", department: "R/D", fullName: "A B", code: "X" })).toContain("/R-D/");
  });
});

describe("parseLinks", () => {
  it("accepts http(s) and trims blanks", () => {
    expect(parseLinks([" https://a.example/x ", ""])).toEqual({ ok: true, links: ["https://a.example/x"] });
  });
  it("rejects other schemes, long links and more than 20", () => {
    expect(parseLinks(["javascript:alert(1)"]).ok).toBe(false);
    expect(parseLinks(["ftp://x.example"]).ok).toBe(false);
    expect(parseLinks([`https://a.example/${"x".repeat(2000)}`]).ok).toBe(false);
    expect(parseLinks(Array.from({ length: 21 }, () => "https://a.example")).ok).toBe(false);
    expect(parseLinks("nope").ok).toBe(false);
  });
});

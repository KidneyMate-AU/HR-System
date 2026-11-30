import { describe, expect, it } from "vitest";
import { brandForeground, safeBrandAccent, safeOrgName } from "@/lib/branding";

describe("safeBrandAccent", () => {
  it("keeps a #RRGGBB value", () => {
    expect(safeBrandAccent("#112233")).toBe("#112233");
    expect(safeBrandAccent("#0f6e7a")).toBe("#0f6e7a");
  });
  it("falls back for anything else, including CSS injection", () => {
    for (const bad of ["red;}body{display:none", "#FFF", "#GGGGGG", "", null, undefined, 42]) {
      expect(safeBrandAccent(bad)).toBe("#0F6E7A");
    }
  });
});

describe("safeOrgName", () => {
  it("trims a real name", () => {
    expect(safeOrgName("  Acme Health ")).toBe("Acme Health");
  });
  it("falls back when empty, missing or too long", () => {
    expect(safeOrgName("   ")).toBe("KidneyMate");
    expect(safeOrgName(null)).toBe("KidneyMate");
    expect(safeOrgName("x".repeat(121))).toBe("KidneyMate");
  });
});

describe("brandForeground", () => {
  it("uses white on the default teal and dark text on a light accent", () => {
    expect(brandForeground("#0F6E7A")).toBe("#ffffff");
    expect(brandForeground("#FFE000")).toBe("#111111");
  });
});

import { describe, expect, it } from "vitest";
import { toCsv } from "@/lib/finance/csv";
import { resolvePeriod } from "@/lib/finance/reports";

describe("toCsv", () => {
  it("quotes commas, quotes and newlines", () => {
    expect(toCsv(["a", "b"], [["x,y", 'say "hi"'], ["line1\nline2", null]])).toBe('a,b\r\n"x,y","say ""hi"""\r\n"line1\nline2",\r\n');
  });
  it("neutralises formulas but leaves signed numbers alone", () => {
    expect(toCsv(["c"], [["=SUM(A1)"], ["+1+1"], ["-cmd"], ["@x"], ["-437.50"], ["12.50"]])).toBe("c\r\n'=SUM(A1)\r\n'+1+1\r\n'-cmd\r\n'@x\r\n-437.50\r\n12.50\r\n");
  });
  it("quotes after neutralising", () => {
    expect(toCsv(["c"], [["=A,B"]])).toBe("c\r\n\"'=A,B\"\r\n");
  });
});

describe("resolvePeriod", () => {
  it("month", () => expect(resolvePeriod("month", "2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" }));
  it("calendar year", () => expect(resolvePeriod("calendar_year", "2026-12-06")).toEqual({ from: "2026-01-01", to: "2026-12-31" }));
  it("AU financial year", () => {
    expect(resolvePeriod("au_financial_year", "2026-12-06")).toEqual({ from: "2026-07-01", to: "2027-06-30" });
    expect(resolvePeriod("au_financial_year", "2027-06-30")).toEqual({ from: "2026-07-01", to: "2027-06-30" });
    expect(resolvePeriod("au_financial_year", "2027-07-01")).toEqual({ from: "2027-07-01", to: "2028-06-30" });
  });
  it("custom needs a valid ordered range", () => {
    expect(resolvePeriod("custom", "2026-01-01", { from: "2026-03-01", to: "2026-03-31" })).toEqual({ from: "2026-03-01", to: "2026-03-31" });
    expect(() => resolvePeriod("custom", "2026-01-01", { from: "2026-04-01", to: "2026-03-31" })).toThrow();
  });
});

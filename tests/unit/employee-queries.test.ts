import { describe, expect, it } from "vitest";
import { buildEmployeeSearchFilter, buildUserSearchFilter } from "@/lib/employees/queries";

// Each value is a PostgREST double-quoted string, where a backslash escapes the next
// character, so a LIKE escape such as \% travels as \\% (checked against local PostgREST).
describe("buildEmployeeSearchFilter", () => {
  it("escapes %, _ and , inside each ilike clause", () => {
    const filter = buildEmployeeSearchFilter("50%_off,x");
    const clauses = filter.split(/,(?=[a-z_]+\.(?:ilike|in)\.)/);
    expect(clauses).toEqual([
      String.raw`employee_code.ilike."%50\\%\\_off\\,x%"`,
      String.raw`job_title.ilike."%50\\%\\_off\\,x%"`,
      String.raw`preferred_name.ilike."%50\\%\\_off\\,x%"`,
    ]);
    for (const clause of clauses) expect(clause).toContain(String.raw`50\\%\\_off\\,x`);
  });

  it("escapes backslashes and double quotes so the value can't end early", () => {
    expect(buildEmployeeSearchFilter(String.raw`a\b"c`)).toContain(
      String.raw`job_title.ilike."%a\\\\b\"c%"`,
    );
  });

  it("trims the query", () => {
    expect(buildEmployeeSearchFilter("  dev  ")).toBe(
      'employee_code.ilike."%dev%",job_title.ilike."%dev%",preferred_name.ilike."%dev%"',
    );
  });

  it("adds the ids whose name or username matched", () => {
    const ids = ["22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333"];
    expect(buildEmployeeSearchFilter("jo", ids)).toBe(
      'employee_code.ilike."%jo%",job_title.ilike."%jo%",preferred_name.ilike."%jo%",' +
        `id.in.(${ids.join(",")})`,
    );
  });
});

describe("buildUserSearchFilter", () => {
  it("matches the full name or username with the same escaping", () => {
    expect(buildUserSearchFilter("50%_off,x")).toBe(
      String.raw`full_name.ilike."%50\\%\\_off\\,x%",username.ilike."%50\\%\\_off\\,x%"`,
    );
  });
});

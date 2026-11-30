import { describe, expect, it, vi } from "vitest";
import { escapeHtml, escapeMarkdown, renderMergeFields } from "@/lib/email/merge";

describe("renderMergeFields", () => {
  it("escapes values and tolerates spaces in braces", () => {
    const r = renderMergeFields("Hi {{ employee_name }}", { employee_name: "<b>Ann</b>" }, escapeHtml);
    expect(r.text).toBe("Hi &lt;b&gt;Ann&lt;/b&gt;");
    expect(r.unknownFields).toEqual([]);
  });
  it("blanks unknown fields and lists them", () => {
    const r = renderMergeFields("Pay {{salary}}.", {}, escapeHtml);
    expect(r.text).toBe("Pay .");
    expect(r.unknownFields).toEqual(["salary"]);
  });
  it("treats null as empty without flagging it unknown", () => {
    const r = renderMergeFields("a{{x}}b", { x: null }, escapeHtml);
    expect(r.text).toBe("ab");
    expect(r.unknownFields).toEqual([]);
  });
});

describe("escapers", () => {
  it("escapeHtml covers & < > \" '", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
  it("escapeMarkdown backslash-escapes syntax", () => {
    expect(escapeMarkdown("*Bold* [x](y)")).toBe("\\*Bold\\* \\[x\\]\\(y\\)");
    expect(escapeMarkdown("1. item")).toBe("1\\. item");
  });
});

describe("renderEmail", () => {
  it("falls back to defaults and escapes html only", async () => {
    vi.resetModules();
    vi.doMock("@/lib/supabase/admin", () => ({
      createAdminSupabase: () => {
        throw new Error("no db");
      },
    }));
    const { renderEmail } = await import("@/lib/email/templates");
    const out = await renderEmail("password_reset", {
      employee_name: "<Ann>",
      org_name: "KM",
      reset_link: "https://x.test/r?a=1&b=2",
      expires_in: "1 hour",
    });
    expect(out.subject).toBe("Reset your KM password");
    expect(out.text).toContain("Hi <Ann>,");
    expect(out.html).toContain("Hi &lt;Ann&gt;,");
    expect(out.html).toContain('href="https://x.test/r?a=1&amp;b=2"');
    expect(out.html).not.toContain("<Ann>");
    vi.doUnmock("@/lib/supabase/admin");
  });
  it("uses the stored row when present", async () => {
    vi.resetModules();
    vi.doMock("@/lib/supabase/admin", () => ({
      createAdminSupabase: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { subject: "S {{org_name}}", body_md: "B {{employee_name}}" },
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));
    const { renderEmail } = await import("@/lib/email/templates");
    const out = await renderEmail("offer_letter_issued", { org_name: "KM", employee_name: "Ann" });
    expect(out.subject).toBe("S KM");
    expect(out.text).toBe("B Ann");
    vi.doUnmock("@/lib/supabase/admin");
  });
});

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
  async function renderWithRow(row: { subject: string; body_md: string }, values: Record<string, string>) {
    vi.resetModules();
    vi.doMock("@/lib/supabase/admin", () => ({
      createAdminSupabase: () => ({
        from: () => ({
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
        }),
      }),
    }));
    const { renderEmail } = await import("@/lib/email/templates");
    const out = await renderEmail("offer_letter_issued", values);
    vi.doUnmock("@/lib/supabase/admin");
    return out;
  }

  it("escapes the template's own literal text in html", async () => {
    const out = await renderWithRow({ subject: "s", body_md: "R&D <b>x</b> a < b" }, {});
    expect(out.html).toContain("R&amp;D &lt;b&gt;x&lt;/b&gt; a &lt; b");
    expect(out.text).toBe("R&D <b>x</b> a < b");
  });
  it("keeps a merged link with quotes and ampersands safe in the href", async () => {
    const out = await renderWithRow(
      { subject: "s", body_md: "Go: {{offer_link}}" },
      { offer_link: 'https://x.test/a?b=1&c="2"' },
    );
    expect(out.html).toContain('href="https://x.test/a?b=1&amp;c=&quot;2"');
    expect(out.html).toContain(
      '<a href="https://x.test/a?b=1&amp;c=&quot;2" style="color:#0F6E7A">https://x.test/a?b=1&amp;c=&quot;2</a>&quot;',
    );
  });
  it("collapses CRLF in the subject", async () => {
    const out = await renderWithRow({ subject: "A {{org_name}}", body_md: "b" }, { org_name: "x\r\nBcc: y" });
    expect(out.subject).toBe("A x Bcc: y");
  });
  it("does not swallow trailing punctuation into the link", async () => {
    const out = await renderWithRow(
      { subject: "s", body_md: "Open (see {{offer_link}}). Or {{offer_link}}!" },
      { offer_link: "https://x.test/a" },
    );
    expect(out.html).toContain('<a href="https://x.test/a" style="color:#0F6E7A">https://x.test/a</a>). Or');
    expect(out.html).toContain("</a>!");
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

describe("renderEmail branding", () => {
  it("turns a link-only paragraph into a labelled button and keeps the plain link", async () => {
    vi.resetModules();
    vi.doMock("@/lib/supabase/admin", () => ({
      createAdminSupabase: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { subject: "s", body_md: "Hi\n\n{{activation_link}}", org_name: "KidneyMate", brand_accent: "#123456" },
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));
    const { renderEmail } = await import("@/lib/email/templates");
    const out = await renderEmail("account_activation", { activation_link: "https://x.test/a" });
    vi.doUnmock("@/lib/supabase/admin");
    expect(out.html).toContain('href="https://x.test/a" style="display:inline-block;background:#123456');
    expect(out.html).toContain(">Activate account</a>");
    expect(out.html).toContain("Or copy this link:");
    expect(out.text).toBe("Hi\n\nhttps://x.test/a");
  });
});

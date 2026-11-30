import { afterEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();
vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));

import { isEmailConfigured, sendEmail } from "@/lib/email/send";

const msg = { to: "a@b.test", subject: "s", html: "<p>h</p>", text: "h" };

afterEach(() => {
  vi.unstubAllEnvs();
  send.mockReset();
});

describe("sendEmail", () => {
  it("returns not_configured when env is unset", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("RESEND_FROM", "");
    expect(isEmailConfigured()).toBe(false);
    expect(await sendEmail(msg)).toEqual({ sent: false, reason: "not_configured" });
    expect(send).not.toHaveBeenCalled();
  });
  it("returns failed when Resend rejects", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    vi.stubEnv("RESEND_FROM", "KM <hr@x.test>");
    send.mockRejectedValue(new Error("boom"));
    expect(await sendEmail(msg)).toMatchObject({ sent: false, reason: "failed" });
  });
  it("returns failed when Resend returns an error object", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    vi.stubEnv("RESEND_FROM", "KM <hr@x.test>");
    send.mockResolvedValue({ data: null, error: { message: "bad" } });
    expect(await sendEmail(msg)).toMatchObject({ sent: false, reason: "failed" });
  });
  it("returns the id on success", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    vi.stubEnv("RESEND_FROM", "KM <hr@x.test>");
    send.mockResolvedValue({ data: { id: "e1" } });
    expect(await sendEmail(msg)).toEqual({ sent: true, id: "e1" });
  });
});

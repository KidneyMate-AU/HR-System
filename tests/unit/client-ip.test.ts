import { describe, expect, it } from "vitest";
import { clientIpFrom } from "@/lib/auth/client-ip";

const reader = (values: Record<string, string>) => new Headers(values);

describe("clientIpFrom", () => {
  it("prefers the Netlify connection IP", () => {
    expect(
      clientIpFrom(reader({ "x-nf-client-connection-ip": "203.0.113.7", "x-forwarded-for": "10.0.0.1" })),
    ).toBe("203.0.113.7");
  });
  it("falls back to the first x-forwarded-for entry", () => {
    expect(clientIpFrom(reader({ "x-forwarded-for": " 198.51.100.2 , 10.0.0.1" }))).toBe("198.51.100.2");
  });
  it("ignores a blank Netlify header", () => {
    expect(clientIpFrom(reader({ "x-nf-client-connection-ip": " ", "x-forwarded-for": "198.51.100.3" }))).toBe(
      "198.51.100.3",
    );
  });
  it("is 'unknown' with neither header", () => {
    expect(clientIpFrom(reader({}))).toBe("unknown");
  });
});

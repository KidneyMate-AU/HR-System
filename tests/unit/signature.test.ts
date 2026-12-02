import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseSignatureDataUrl } from "@/lib/offers/signature";

const MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const url = (bytes: Buffer) => `data:image/png;base64,${bytes.toString("base64")}`;
const png = (size: number) => Buffer.concat([Buffer.from(MAGIC), Buffer.alloc(size - 8, 7)]);

describe("parseSignatureDataUrl", () => {
  it("accepts a PNG data URL of a sensible size and returns the bare base64", () => {
    const b = png(2000);
    expect(parseSignatureDataUrl(url(b))).toBe(b.toString("base64"));
  });
  it("rejects a non-PNG, a wrong prefix and non-strings", () => {
    expect(parseSignatureDataUrl(url(Buffer.alloc(2000, 1)))).toBeNull();
    expect(parseSignatureDataUrl(`data:image/jpeg;base64,${png(2000).toString("base64")}`)).toBeNull();
    expect(parseSignatureDataUrl(null)).toBeNull();
  });
  it("rejects an oversized image", () => {
    expect(parseSignatureDataUrl(url(png(150 * 1024 + 1)))).toBeNull();
    expect(parseSignatureDataUrl(url(png(150 * 1024)))).not.toBeNull();
  });
  it("rejects an empty canvas (a tiny PNG)", () => {
    expect(parseSignatureDataUrl(url(png(120)))).toBeNull();
    expect(parseSignatureDataUrl(url(deflateSync(Buffer.alloc(0))))).toBeNull();
  });
});

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

function derive(info: string): Buffer {
  const k = process.env.APP_ENCRYPTION_KEY;
  if (!k || k.length < 32) throw new Error("APP_ENCRYPTION_KEY is not set (or shorter than 32 characters).");
  return Buffer.from(hkdfSync("sha256", k, "kidneymate", info, 32));
}

/** AES-256-GCM with an HKDF-derived key. Output: base64url(iv | tag | ciphertext). */
export function seal(plaintext: string, info: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", derive(info), iv);
  const body = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

/** The plaintext, or throws when the box was tampered with or sealed under a different key or info. */
export function open(box: string, info: string): string {
  const raw = Buffer.from(box, "base64url");
  if (raw.length < 29) throw new Error("invalid secret box");
  const d = createDecipheriv("aes-256-gcm", derive(info), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}

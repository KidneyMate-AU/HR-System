import { z } from "zod";

export const SIGNATURE_PREFIX = "data:image/png;base64,";
export const MAX_SIGNATURE_BYTES = 150 * 1024;
/** A blank canvas encodes to well under this, so it also rejects "nothing drawn". */
export const MIN_SIGNATURE_BYTES = 200;
export const SIGN_NAME_ERROR = "Type your full legal name exactly as shown";
export const SIGNATURE_ERROR = "Draw your signature in the box.";

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const signatureSchema = z
  .string()
  .max(Math.ceil((MAX_SIGNATURE_BYTES * 4) / 3) + SIGNATURE_PREFIX.length + 8)
  .startsWith(SIGNATURE_PREFIX)
  .transform((s) => s.slice(SIGNATURE_PREFIX.length))
  .refine((b64) => /^[A-Za-z0-9+/]+={0,2}$/.test(b64))
  .transform((b64) => ({ b64, bytes: Buffer.from(b64, "base64") }))
  .refine(({ bytes }) => bytes.length >= MIN_SIGNATURE_BYTES && bytes.length <= MAX_SIGNATURE_BYTES)
  .refine(({ bytes }) => bytes.subarray(0, 8).equals(PNG_MAGIC));

/** The base64 PNG (no prefix) from a canvas data URL, or null if it isn't a plausible, non-empty PNG. */
export function parseSignatureDataUrl(dataUrl: unknown): string | null {
  const r = signatureSchema.safeParse(dataUrl);
  return r.success ? r.data.b64 : null;
}

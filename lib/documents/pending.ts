import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Database } from "@/lib/database.types";

export const PENDING_TTL_MS = 15 * 60 * 1000;

export type PendingUpload = {
  kind: "document" | "avatar" | "logo" | "work_update" | "task" | "request";
  path: string;
  employeeId: string;
  /** Empty for avatars. */
  documentId: string;
  newDocument: boolean;
  versionNo: number;
  type: Database["public"]["Enums"]["document_type"];
  title: string;
  mimeType: string;
  sizeBytes: number;
  uploaderId: string;
};

type Signed = PendingUpload & { exp: number };

function key(): string {
  const k = process.env.APP_ENCRYPTION_KEY;
  if (!k || k.length < 32) throw new Error("APP_ENCRYPTION_KEY is not set (or shorter than 32 characters).");
  return k;
}

function mac(body: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(body).digest();
}

/** An opaque, tamper-proof token for an upload the server has authorised. Throws without a key. */
export function signPending(payload: PendingUpload, now: number = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: now + PENDING_TTL_MS } satisfies Signed)).toString("base64url");
  return `${body}.${mac(body, key()).toString("base64url")}`;
}

/** The payload, or null when the token is forged, expired, malformed or the key is unset. */
export function verifyPending(token: string, now: number = Date.now()): PendingUpload | null {
  let secret: string;
  try {
    secret = key();
  } catch {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts as [string, string];
  const given = Buffer.from(sig, "base64url");
  const expected = mac(body, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Signed;
    if (typeof parsed.exp !== "number" || parsed.exp < now) return null;
    const rest: Partial<Signed> = { ...parsed };
    delete rest.exp;
    return rest as PendingUpload;
  } catch {
    return null;
  }
}

import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { open, seal } from "@/lib/crypto/secret-box";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { googleDriveClient, type DriveClient } from "./client";

export const DEFAULT_DRIVE_FOLDER_ID = "1Ym550DVU_PL4gpmGMi9S0035C4MjOaWM";
export const GOOGLE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const STATE_COOKIE = "km_google_state";
const PROVIDER = "google_drive";
const INFO = "google-oauth";

export const isGoogleConfigured = (): boolean => !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;

export const redirectUri = (): string =>
  `${(process.env.NEXT_PUBLIC_ADMIN_ORIGIN ?? "").replace(/\/$/, "")}/api/integrations/google/callback`;

function oauthClient(): OAuth2Client {
  return new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, redirectUri());
}

const STATE_MAX_AGE_MS = 10 * 60_000;

function stateMac(body: string, userId: string): string {
  const key = process.env.APP_ENCRYPTION_KEY;
  if (!key || key.length < 32) throw new Error("APP_ENCRYPTION_KEY is not set (or shorter than 32 characters).");
  return createHmac("sha256", key).update(`${body}.${userId}`).digest("base64url");
}

/** A cookie-bound CSRF state: iat.nonce.hmac(iat.nonce, admin id). */
export function newState(userId: string, now: number = Date.now()): string {
  const body = `${now}.${randomBytes(16).toString("base64url")}`;
  return `${body}.${stateMac(body, userId)}`;
}

export function stateValid(cookie: string | undefined, param: string | null, userId: string, now: number = Date.now()): boolean {
  if (!cookie || !param || cookie !== param) return false;
  const [iat, nonce, mac] = param.split(".");
  if (!iat || !nonce || !mac) return false;
  const age = now - Number(iat);
  if (!Number.isFinite(age) || age < 0 || age > STATE_MAX_AGE_MS) return false;
  const want = Buffer.from(stateMac(`${iat}.${nonce}`, userId));
  const got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function authUrl(state: string): string {
  return oauthClient().generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [GOOGLE_SCOPE],
    state,
  });
}

/** Exchanges the code and stores the refresh token encrypted. False when Google sent no refresh token. */
export async function storeConnection(code: string, adminId: string): Promise<boolean> {
  const { tokens } = await oauthClient().getToken(code);
  if (!tokens.refresh_token) return false;
  const { error } = await createAdminSupabase()
    .from("integration_credentials")
    .upsert(
      { provider: PROVIDER, ciphertext: seal(tokens.refresh_token, INFO), updated_by: adminId, updated_at: new Date().toISOString() },
      { onConflict: "provider" },
    );
  if (error) throw new Error("could not store credentials");
  return true;
}

export async function saveFolderId(folderId: string, adminId: string): Promise<boolean> {
  const db = createAdminSupabase();
  const { data: cur } = await db.from("integration_credentials").select("config").eq("provider", PROVIDER).maybeSingle();
  // The work-updates folder must never be one of the restricted ones.
  const restricted = ((cur?.config ?? {}) as { restricted?: Record<string, { folderId?: string }> }).restricted ?? {};
  if (Object.values(restricted).some((r) => r?.folderId === folderId)) return false;
  // Merge: the restricted-folder settings live in the same config.
  const { data, error } = await db
    .from("integration_credentials")
    .update({ config: { ...((cur?.config ?? {}) as object), folderId }, updated_by: adminId, updated_at: new Date().toISOString() })
    .eq("provider", PROVIDER)
    .select("provider");
  return !error && !!data?.length;
}

type Connection = { refreshToken: string; folderId: string };

async function loadConnection(): Promise<Connection | null> {
  if (!isGoogleConfigured()) return null;
  const { data } = await createAdminSupabase()
    .from("integration_credentials")
    .select("ciphertext, config")
    .eq("provider", PROVIDER)
    .maybeSingle();
  if (!data) return null;
  const cfg = (data.config ?? {}) as { folderId?: string };
  return { refreshToken: open(data.ciphertext, INFO), folderId: cfg.folderId || DEFAULT_DRIVE_FOLDER_ID };
}

export type DriveContext = { drive: DriveClient; rootFolderId: string };

/** The live Drive client and root folder, or null when Google isn't configured or connected. */
export async function getDriveContext(): Promise<DriveContext | null> {
  const c = await loadConnection();
  if (!c) return null;
  const auth = oauthClient();
  auth.setCredentials({ refresh_token: c.refreshToken });
  return { drive: googleDriveClient(auth), rootFolderId: c.folderId };
}

export async function connectionStatus(): Promise<{
  configured: boolean;
  connected: boolean;
  folderId: string;
  restricted: Record<string, { folderId: string; verifiedAt: string }>;
}> {
  const configured = isGoogleConfigured();
  const { data } = configured
    ? await createAdminSupabase().from("integration_credentials").select("config").eq("provider", PROVIDER).maybeSingle()
    : { data: null };
  const cfg = (data?.config ?? {}) as { folderId?: string; restricted?: Record<string, { folderId: string; verifiedAt: string }> };
  return { configured, connected: !!data, folderId: cfg.folderId || DEFAULT_DRIVE_FOLDER_ID, restricted: cfg.restricted ?? {} };
}

/** A short-lived access token for the browser Picker. */
export async function pickerAccessToken(): Promise<string | null> {
  const c = await loadConnection();
  if (!c) return null;
  const auth = oauthClient();
  auth.setCredentials({ refresh_token: c.refreshToken });
  return (await auth.getAccessToken()).token ?? null;
}

/** Creates and deletes a probe file; also reports whether the folder is link-shared. */
export async function testConnection(ctx: DriveContext): Promise<{ publicShare: boolean }> {
  const id = await ctx.drive.createFile(ctx.rootFolderId, "kidneymate-connection-test.txt", "text/plain", "probe");
  await ctx.drive.deleteFile(id);
  return { publicShare: await ctx.drive.isPubliclyShared(ctx.rootFolderId) };
}

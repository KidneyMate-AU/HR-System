import "server-only";

export type PostResult = { ok: true } | { ok: false; retry: boolean; code: string };

/** Posts one message. Never logs the URL or body; only a code comes back. */
export async function postToWebhook(url: string, body: unknown): Promise<PostResult> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return { ok: true };
    if (res.status === 401 || res.status === 404) return { ok: false, retry: false, code: "webhook_invalid" };
    if (res.status === 429 || res.status >= 500) return { ok: false, retry: true, code: `discord_${res.status}` };
    return { ok: false, retry: false, code: `discord_${res.status}` };
  } catch {
    return { ok: false, retry: true, code: "discord_unreachable" };
  }
}

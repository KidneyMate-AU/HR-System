import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { GENERIC_ERROR, sendPasswordResetLink, type LinkDelivery } from "@/lib/employees/account-service";

type Client = SupabaseClient<Database>;
export type ApproveResult = { ok: true; delivery: LinkDelivery } | { ok: false; error: string };

/**
 * Admin approval of a password_reset request: issues the reset link through Phase 2's
 * sendPasswordResetLink (service client), then resolves the request as the admin (their own
 * client, so the RPC's admin check and the audit actor are theirs).
 */
export async function approvePasswordReset(admin: Client, service: Client, requestId: string, adminId: string): Promise<ApproveResult> {
  const { data: req } = await admin.from("requests").select("employee_id, type, status").eq("id", requestId).maybeSingle();
  if (!req || req.type !== "password_reset" || (req.status !== "open" && req.status !== "awaiting_response")) {
    return { ok: false, error: "This request can't be approved." };
  }
  const sent = await sendPasswordResetLink(service, req.employee_id, adminId);
  if (!sent.ok) return { ok: false, error: sent.error };
  const { error } = await admin.rpc("resolve_request", {
    p_request: requestId,
    p_status: "resolved",
    p_body: "Approved. A password reset link has been sent.",
  });
  if (error) {
    console.error("Reset link sent but the request could not be resolved:", error.code);
    return { ok: false, error: `${GENERIC_ERROR} The reset link was issued; resolve the request manually.` };
  }
  return { ok: true, delivery: sent.delivery };
}

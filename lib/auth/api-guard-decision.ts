import { adminIdleDecision } from "@/lib/portal";

/**
 * Whether a signed-in user may use an API route (these sit outside the proxy, so the
 * proxy's admin checks don't run). Admins need an active account, aal2 and a live
 * activity cookie; employees need to be onboarding or active.
 */
export function apiAccessAllowed(input: {
  role: string;
  status: string;
  aal: string | null;
  adminSeenMs: number | null;
  nowMs: number;
}): boolean {
  if (input.role === "admin") {
    return (
      input.status === "active" &&
      input.aal === "aal2" &&
      adminIdleDecision(input.adminSeenMs, input.nowMs) !== "expired"
    );
  }
  return input.role === "employee" && (input.status === "onboarding" || input.status === "active");
}

export type GuardPortal = "admin" | "employee";
export type GuardDecision =
  | { kind: "ok" }
  | { kind: "login" }
  | { kind: "forbidden" }
  | { kind: "mfa" };

/**
 * Pure access decision. `row` is null when the user's app_users row is hidden
 * by RLS (suspended, archived, invited) or missing; that is forbidden, not
 * "signed out", so the caller must end the live session.
 */
export function guardDecision(input: {
  hasAuthUser: boolean;
  row: { role: string; status: string } | null;
  portal: GuardPortal;
  aal?: string | null;
}): GuardDecision {
  const { hasAuthUser, row, portal, aal } = input;
  if (!hasAuthUser) return { kind: "login" };
  if (!row || row.role !== portal) return { kind: "forbidden" };
  if (portal === "admin") {
    if (row.status !== "active") return { kind: "forbidden" };
    if (aal !== "aal2") return { kind: "mfa" };
    return { kind: "ok" };
  }
  if (row.status !== "onboarding" && row.status !== "active") return { kind: "forbidden" };
  return { kind: "ok" };
}

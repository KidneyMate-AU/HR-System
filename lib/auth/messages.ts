import { isAuthRetryableFetchError, type AuthError } from "@supabase/supabase-js";

/** User-facing auth messages shared by the sign-in and MFA actions ("use server" files can't export constants). */
export const RATE_LIMIT_MESSAGE = "Too many attempts. Please wait a few minutes and try again.";
export const SIGN_IN_UNAVAILABLE = "We couldn't sign you in right now. Please try again shortly.";

/** True when Supabase Auth itself failed (unreachable or 5xx), as opposed to rejecting the credentials. */
export function isAuthServiceError(error: AuthError): boolean {
  return isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500;
}

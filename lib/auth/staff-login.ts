import "server-only";
import { createAdminSupabase } from "@/lib/supabase/admin";

/**
 * Maps a username to its login email. Null unless the account is an employee
 * with status onboarding or active. Kept out of the "use server" actions file
 * so it is not exposed as a public endpoint.
 */
export async function resolveStaffLogin(username: string): Promise<{ email: string } | null> {
  const { data, error } = await createAdminSupabase().rpc("auth_email_for_username", {
    p_username: username,
  });
  if (error) throw new Error(`Username lookup failed: ${error.message}`);
  const row = (data as { email: string; role: string; status: string }[] | null)?.[0];
  if (!row || row.role !== "employee") return null;
  if (row.status !== "onboarding" && row.status !== "active") return null;
  return { email: row.email };
}

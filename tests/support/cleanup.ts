import { execFileSync } from "node:child_process";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

const DB_URL = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:55322/postgres";

/**
 * Removes offers in one statement. offer_letters and offer_letter_versions reference each
 * other and answered offers are frozen, so versions and drafts go first (as CTEs).
 */
export function deleteOffers(offerIds: string[]): void {
  if (offerIds.length === 0) return;
  const ids = `'{${offerIds.join(",")}}'::uuid[]`;
  execFileSync(
    "psql",
    [
      DB_URL,
      "-q",
      "-c",
      `with s as (delete from public.offer_signatures where offer_id = any(${ids})),
            v as (delete from public.offer_letter_versions where offer_id = any(${ids})),
            d as (delete from public.offer_letter_drafts where offer_id = any(${ids}))
       delete from public.offer_letters where id = any(${ids})`,
    ],
    { stdio: "pipe" },
  );
}

/**
 * Removes test employees and everything they own: offers, document versions and their
 * storage objects, documents, tokens, the employee and app_users rows, and the auth user.
 */
export async function deleteEmployees(db: SupabaseClient<Database>, employeeIds: string[]): Promise<void> {
  if (employeeIds.length === 0) return;
  const { data: offers } = await db.from("offer_letters").select("id").in("employee_id", employeeIds);
  deleteOffers((offers ?? []).map((o) => o.id));
  for (const id of employeeIds) {
    const { data: docs } = await db.from("employee_documents").select("id").eq("employee_id", id);
    const ids = (docs ?? []).map((d) => d.id);
    if (ids.length) {
      const { data: vers } = await db.from("employee_document_versions").select("storage_path").in("document_id", ids);
      const paths = (vers ?? []).map((v) => v.storage_path);
      if (paths.length) await db.storage.from("hr-documents").remove(paths);
      await db.from("employee_documents").update({ current_version_id: null }).in("id", ids);
      await db.from("employee_document_versions").delete().in("document_id", ids);
      await db.from("employee_documents").delete().in("id", ids);
    }
    await db.from("auth_tokens").delete().eq("user_id", id);
    await db.from("employees").delete().eq("id", id);
    await db.from("app_users").delete().eq("id", id);
    await db.auth.admin.deleteUser(id);
  }
}

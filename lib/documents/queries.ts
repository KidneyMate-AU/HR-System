import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { createServerSupabase } from "@/lib/supabase/server";

type DocumentType = Database["public"]["Enums"]["document_type"];

export type DocumentVersion = {
  id: string;
  versionNo: number;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
};

export type DocumentRow = {
  id: string;
  employeeId: string;
  type: DocumentType;
  title: string;
  visibleToEmployee: boolean;
  createdAt: string;
  current: DocumentVersion | null;
  /** Newest first. */
  versions: DocumentVersion[];
};

/** Documents (with every version) the given client may see; RLS decides, so employees get only shared ones. */
export async function listDocumentsWith(client: SupabaseClient<Database>, employeeId: string): Promise<DocumentRow[]> {
  const { data: docs, error } = await client
    .from("employee_documents")
    .select("id, employee_id, type, title, visible_to_employee, current_version_id, created_at")
    .eq("employee_id", employeeId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load documents: ${error.message}`);
  if (docs.length === 0) return [];

  const { data: versions, error: vError } = await client
    .from("employee_document_versions")
    .select("id, document_id, version_no, mime_type, size_bytes, created_at")
    .in("document_id", docs.map((d) => d.id))
    .order("version_no", { ascending: false });
  if (vError) throw new Error(`Could not load document versions: ${vError.message}`);

  const byDoc = new Map<string, DocumentVersion[]>();
  for (const v of versions) {
    const list = byDoc.get(v.document_id) ?? [];
    list.push({ id: v.id, versionNo: v.version_no, mimeType: v.mime_type, sizeBytes: v.size_bytes, createdAt: v.created_at });
    byDoc.set(v.document_id, list);
  }
  return docs.map((d) => {
    const list = byDoc.get(d.id) ?? [];
    return {
      id: d.id,
      employeeId: d.employee_id,
      type: d.type,
      title: d.title,
      visibleToEmployee: d.visible_to_employee,
      createdAt: d.created_at,
      current: list.find((v) => v.id === d.current_version_id) ?? null,
      versions: list,
    };
  });
}

/** The signed-in user's view of an employee's documents (RLS applies). */
export async function listDocuments(employeeId: string): Promise<DocumentRow[]> {
  return listDocumentsWith(await createServerSupabase(), employeeId);
}

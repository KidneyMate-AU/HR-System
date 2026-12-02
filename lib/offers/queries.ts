import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

type OfferStatus = Database["public"]["Enums"]["offer_status"];

export type OfferVersion = {
  id: string;
  versionNo: number;
  issuedAt: string;
  documentVersionId: string;
  /** sha256 of the issued PDF; null for versions issued before checksums were kept. */
  checksum: string | null;
};

export type OfferRow = {
  id: string;
  employeeId: string;
  status: OfferStatus;
  agreementType: Database["public"]["Enums"]["agreement_type"];
  /** Null for offer letters. */
  title: string | null;
  parentId: string | null;
  signedDocumentVersionId: string | null;
  createdAt: string;
  currentVersionId: string | null;
  currentVersionNo: number | null;
  currentDocumentVersionId: string | null;
  currentChecksum: string | null;
  issuedAt: string | null;
  respondedAt: string | null;
  respondedVersionNo: number | null;
  /** Who signed it and when. Never carries the drawn image. */
  signature: { id: string; signerName: string; signedAt: string; signedDocumentVersionId: string | null } | null;
  /** Newest first. */
  versions: OfferVersion[];
};

/**
 * An employee's offers, read as the given client so RLS decides: an employee sees only their
 * own issued, accepted or declined offers; an admin sees drafts too. Drafts text is never read here.
 */
export async function listOffersWith(client: SupabaseClient<Database>, employeeId: string): Promise<OfferRow[]> {
  const { data: offers, error } = await client
    .from("offer_letters")
    .select("id, employee_id, status, agreement_type, title, parent_id, signed_document_version_id, created_at, current_version_id, responded_version_id, responded_at")
    .eq("employee_id", employeeId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load offers: ${error.message}`);
  if (offers.length === 0) return [];

  const { data: versions, error: vError } = await client
    .from("offer_letter_versions")
    .select("id, offer_id, version_no, issued_at, document_version_id, checksum")
    .in("offer_id", offers.map((o) => o.id))
    .order("version_no", { ascending: false });
  if (vError) throw new Error(`Could not load offer versions: ${vError.message}`);

  const { data: sigs, error: gError } = await client
    .from("offer_signatures")
    .select("id, offer_id, typed_name, signed_at, signed_document_version_id")
    .in("offer_id", offers.map((o) => o.id));
  if (gError) throw new Error(`Could not load signatures: ${gError.message}`);

  return offers.map((o) => {
    const sig = sigs.find((g) => g.offer_id === o.id);
    const list: OfferVersion[] = versions
      .filter((v) => v.offer_id === o.id)
      .map((v) => ({ id: v.id, versionNo: v.version_no, issuedAt: v.issued_at, documentVersionId: v.document_version_id, checksum: v.checksum }));
    const current = list.find((v) => v.id === o.current_version_id) ?? null;
    const responded = list.find((v) => v.id === o.responded_version_id) ?? null;
    return {
      id: o.id,
      employeeId: o.employee_id,
      status: o.status,
      agreementType: o.agreement_type,
      title: o.title,
      parentId: o.parent_id,
      signedDocumentVersionId: o.signed_document_version_id,
      createdAt: o.created_at,
      currentVersionId: o.current_version_id,
      currentVersionNo: current?.versionNo ?? null,
      currentDocumentVersionId: current?.documentVersionId ?? null,
      currentChecksum: current?.checksum ?? null,
      issuedAt: current?.issuedAt ?? null,
      respondedAt: o.responded_at,
      respondedVersionNo: responded?.versionNo ?? null,
      signature: sig ? { id: sig.id, signerName: sig.typed_name, signedAt: sig.signed_at, signedDocumentVersionId: sig.signed_document_version_id } : null,
      versions: list,
    };
  });
}

export type OfferEditorData = {
  offer: OfferRow;
  /** Admin only: the working text, from the admin-only drafts table. */
  draftBody: string;
};

/** The offer and its working draft for the editor. The client must be an admin's. */
export async function getOfferEditorDataWith(
  client: SupabaseClient<Database>,
  employeeId: string,
  offerId: string,
): Promise<OfferEditorData | null> {
  const offer = (await listOffersWith(client, employeeId)).find((o) => o.id === offerId);
  if (!offer) return null;
  const { data, error } = await client.from("offer_letter_drafts").select("body_md").eq("offer_id", offerId).maybeSingle();
  if (error) throw new Error(`Could not load the offer draft: ${error.message}`);
  return { offer, draftBody: data?.body_md ?? "" };
}

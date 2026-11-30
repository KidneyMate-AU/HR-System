import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OfferEditor } from "@/components/offers/offer-editor";
import { requireAdmin } from "@/lib/auth/guards";
import { getEmployeeProfile } from "@/lib/employees/queries";
import { issueOffer, previewOffer, previewOfferPdf, saveOfferDraft } from "@/lib/offers/actions";
import { getOfferEditorDataWith } from "@/lib/offers/queries";
import { offerValuesFor, previewOfferBody } from "@/lib/offers/service";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Offer letter" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OfferEditorPage({ params }: { params: Promise<{ id: string; offerId: string }> }) {
  const admin = await requireAdmin();
  const { id, offerId } = await params;
  if (!UUID.test(offerId)) notFound();
  const employee = await getEmployeeProfile(id);
  if (!employee) notFound();
  const data = await getOfferEditorDataWith(await createServerSupabase(), employee.id, offerId);
  if (!data) notFound();

  const values = (await offerValuesFor(createAdminSupabase(), employee.id)) ?? undefined;
  const preview = previewOfferBody(data.draftBody, values);

  return (
    <OfferEditor
      key={data.offer.id}
      employeeId={employee.id}
      employeeName={employee.fullName}
      offer={data.offer}
      initialBody={data.draftBody}
      initialBlocks={preview.blocks}
      initialUnknown={preview.unknownFields}
      displayTz={admin.displayTz}
      saveAction={saveOfferDraft}
      previewAction={previewOffer}
      previewPdfAction={previewOfferPdf}
      issueAction={issueOffer}
    />
  );
}

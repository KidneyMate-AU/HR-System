import type { Metadata } from "next";
import { OfferResponse } from "@/components/offers/offer-response";
import { requireEmployee } from "@/lib/auth/guards";
import { respondToOffer, signAndAcceptOffer } from "@/lib/offers/actions";
import { listOffersWith } from "@/lib/offers/queries";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Agreements" };

export default async function Page() {
  const user = await requireEmployee();
  // RLS hides drafts, so these are the issued and answered agreements.
  const supabase = await createServerSupabase();
  const agreements = await listOffersWith(supabase, user.id);
  const { data: emp } = await supabase.from("employees").select("legal_name").eq("id", user.id).maybeSingle();
  const legalName = emp?.legal_name?.trim() || user.fullName;
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <h1 className="text-xl font-semibold tracking-tight">Agreements</h1>
      {agreements.length === 0 ? (
        <p className="text-sm text-muted-foreground">You have no agreements yet.</p>
      ) : (
        agreements.map((a) => (
          <OfferResponse
            key={a.id}
            offer={a}
            displayTz={user.displayTz}
            respondAction={respondToOffer}
            signAction={signAndAcceptOffer}
            legalName={legalName}
          />
        ))
      )}
    </div>
  );
}

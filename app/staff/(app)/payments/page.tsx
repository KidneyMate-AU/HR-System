import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ComingSoon } from "@/components/shell/coming-soon";
import { requireEmployee } from "@/lib/auth/guards";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Payments" };

export default async function PaymentsPage() {
  const user = await requireEmployee();
  const { data } = await (await createServerSupabase()).from("employees").select("engagement_type").eq("id", user.id).maybeSingle();
  if (data?.engagement_type !== "contractor") notFound();
  return <ComingSoon title="Payments" />;
}

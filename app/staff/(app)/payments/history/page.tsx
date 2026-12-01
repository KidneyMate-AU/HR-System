import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PaymentHistory } from "@/components/finance/payment-history";
import { requireEmployee } from "@/lib/auth/guards";
import { HISTORY_SELECT, toHistory } from "@/lib/finance/payments";
import { createServerSupabase } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Payment history" };

export default async function PaymentHistoryPage() {
  const user = await requireEmployee();
  const db = await createServerSupabase();
  const { data: emp } = await db.from("employees").select("engagement_type").eq("id", user.id).maybeSingle();
  if (emp?.engagement_type !== "contractor") notFound();
  const { data, error } = await db
    .from("invoices")
    .select(HISTORY_SELECT)
    .eq("employee_id", user.id)
    .neq("status", "draft")
    .order("period_start", { ascending: false });
  if (error) throw new Error(`Could not load your payment history: ${error.message}`);
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Payment history</h1>
        <Link href="/payments" className="text-sm underline">Back to Payments</Link>
      </div>
      <PaymentHistory invoices={toHistory(data ?? [])} mode="staff" />
    </div>
  );
}

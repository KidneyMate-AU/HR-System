import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";
import { requireEmployee } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "Agreements" };

export default async function Page() {
  await requireEmployee();
  return <ComingSoon title="Agreements" />;
}

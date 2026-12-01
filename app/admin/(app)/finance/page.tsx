import type { Metadata } from "next";
import { ComingSoon } from "@/components/shell/coming-soon";
import { requireAdmin } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "Finance" };

export default async function Page() {
  await requireAdmin();
  return <ComingSoon title="Finance" />;
}

import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { AVATAR_BUCKET } from "@/lib/documents/rules";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const notFound = () => new NextResponse("Not found", { status: 404, headers: NO_STORE });

export async function GET(_request: Request, { params }: { params: Promise<{ employeeId: string }> }) {
  const { employeeId } = await params;
  if (!UUID.test(employeeId)) return notFound();
  const user = await requireApiUser();
  if (!user) return notFound();
  // Admins may see anyone's photo; everyone else only their own.
  if (user.role !== "admin" && user.id !== employeeId) return notFound();

  // Read under RLS as the caller; the service client only signs the path that came back.
  const { data: emp } = await (await createServerSupabase())
    .from("employees")
    .select("avatar_path")
    .eq("id", employeeId)
    .maybeSingle();
  if (!emp?.avatar_path) return notFound();

  const { data, error } = await createAdminSupabase().storage.from(AVATAR_BUCKET).createSignedUrl(emp.avatar_path, 60);
  if (error || !data) return notFound();
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: NO_STORE });
}

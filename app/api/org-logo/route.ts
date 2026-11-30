import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { AVATAR_BUCKET } from "@/lib/documents/rules";
import { createAdminSupabase } from "@/lib/supabase/admin";

const NO_STORE = { "Cache-Control": "private, no-store" };

const notFound = () => new NextResponse("Not found", { status: 404, headers: NO_STORE });

/** The organisation logo for signed-in users, as a short-lived signed redirect. */
export async function GET() {
  const user = await requireApiUser();
  if (!user) return notFound();
  const db = createAdminSupabase();
  const { data: org } = await db.from("org_settings").select("logo_path").eq("id", true).maybeSingle();
  if (!org?.logo_path) return notFound();
  const { data, error } = await db.storage.from(AVATAR_BUCKET).createSignedUrl(org.logo_path, 60);
  if (error || !data) return notFound();
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: NO_STORE });
}

import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { STAGING_BUCKET } from "@/lib/work-updates/attachments";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new NextResponse("Not found", { status: 404, headers: NO_STORE });

/** Only files still staged (not yet in Drive) can be fetched here; RLS decides who sees the row. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id) || !(await requireApiUser())) return notFound();
  const { data } = await (await createServerSupabase())
    .from("work_update_attachments")
    .select("storage_path, file_name, drive_file_id")
    .eq("id", id)
    .maybeSingle();
  if (!data || data.drive_file_id) return notFound();
  const download = new URL(request.url).searchParams.get("disposition") === "attachment";
  const { data: signed, error } = await createAdminSupabase()
    .storage.from(STAGING_BUCKET)
    .createSignedUrl(data.storage_path, 60, download ? { download: data.file_name } : undefined);
  if (error || !signed) return notFound();
  return NextResponse.redirect(signed.signedUrl, { status: 302, headers: NO_STORE });
}

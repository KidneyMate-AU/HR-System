import { NextResponse } from "next/server";
import { getCurrentAppUser } from "@/lib/auth/guards";
import { DOCUMENT_BUCKET } from "@/lib/documents/rules";
import { resolveDownload } from "@/lib/documents/service";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGNED_URL_SECONDS = 60;

const notFound = () => new NextResponse("Not found", { status: 404, headers: NO_STORE });

export async function GET(request: Request, { params }: { params: Promise<{ versionId: string }> }) {
  const { versionId } = await params;
  if (!UUID.test(versionId)) return notFound();
  const user = await getCurrentAppUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401, headers: NO_STORE });

  // The version is read as the signed-in user: RLS hides anything they may not see.
  const resolved = await resolveDownload(versionId, await createServerSupabase());
  if (!resolved) return notFound();

  const attachment = new URL(request.url).searchParams.get("disposition") === "attachment";
  const { data, error } = await createAdminSupabase()
    .storage.from(DOCUMENT_BUCKET)
    .createSignedUrl(resolved.storagePath, SIGNED_URL_SECONDS, attachment ? { download: resolved.fileName } : undefined);
  if (error || !data) {
    console.error("Could not sign the document URL:", error);
    return new NextResponse("Unavailable", { status: 502, headers: NO_STORE });
  }
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: NO_STORE });
}

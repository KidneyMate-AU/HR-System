import { NextResponse } from "next/server";
import { AVATAR_BUCKET } from "@/lib/documents/rules";
import { createAdminSupabase } from "@/lib/supabase/admin";

const notFound = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/** The organisation logo, public so email clients can show it. It is a brand asset, never personal data. */
export async function GET() {
  const db = createAdminSupabase();
  const { data: org } = await db.from("org_settings").select("logo_path").eq("id", true).maybeSingle();
  if (!org?.logo_path) return notFound();
  const { data, error } = await db.storage.from(AVATAR_BUCKET).download(org.logo_path);
  if (error || !data) return notFound();
  return new NextResponse(data, {
    headers: {
      "Content-Type": data.type || "image/png",
      // Emails link with ?v=<updated_at>, so a new logo gets a new URL.
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

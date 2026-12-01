import { NextResponse, type NextRequest } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { isGoogleConfigured, STATE_COOKIE, stateValid, storeConnection } from "@/lib/drive/connect";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await requireApiUser();
  if (!user || user.role !== "admin" || !isGoogleConfigured()) return new NextResponse("Not found", { status: 404 });
  const back = (result: string) => {
    const res = NextResponse.redirect(new URL(`/settings?tab=integrations&drive=${result}`, process.env.NEXT_PUBLIC_ADMIN_ORIGIN || req.url), { status: 302 });
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/integrations/google" });
    return res;
  };
  const p = req.nextUrl.searchParams;
  const code = p.get("code");
  // The state cookie is cleared by every outcome of back(), so it is single-use.
  try {
    if (!code || !stateValid(req.cookies.get(STATE_COOKIE)?.value, p.get("state"), user.id)) return back("error");
    return back((await storeConnection(code, user.id)) ? "connected" : "no_refresh_token");
  } catch {
    return back("error");
  }
}

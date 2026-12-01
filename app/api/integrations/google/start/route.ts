import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api-guard";
import { authUrl, isGoogleConfigured, newState, STATE_COOKIE } from "@/lib/drive/connect";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await requireApiUser();
  if (!user || user.role !== "admin" || !isGoogleConfigured()) return new NextResponse("Not found", { status: 404 });
  const state = newState(user.id);
  const res = NextResponse.redirect(authUrl(state), { status: 302 });
  res.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/integrations/google",
    maxAge: 600,
  });
  return res;
}

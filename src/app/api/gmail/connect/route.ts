import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { requireUser } from "@/lib/supabase/server";
import { GMAIL_SCOPES, oauthClient } from "@/lib/gmail/google";

export async function GET() {
  await requireUser();
  const state = randomBytes(16).toString("hex");
  const url = oauthClient().generateAuthUrl({ access_type: "offline", prompt: "consent", scope: GMAIL_SCOPES, state });
  const res = NextResponse.redirect(url);
  res.cookies.set("gmail_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}

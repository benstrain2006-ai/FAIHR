import { NextResponse, type NextRequest } from "next/server";
import { google } from "googleapis";
import { requireUser } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { oauthClient } from "@/lib/gmail/google";
import { encrypt } from "@/lib/crypto";
import { env } from "@/lib/env";

export async function GET(req: NextRequest) {
  const { user, supabase } = await requireUser();
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (!code || !state || state !== req.cookies.get("gmail_oauth_state")?.value) {
    return NextResponse.redirect(new URL("/settings?gmail=failed", req.url));
  }
  const auth = oauthClient();
  const { tokens } = await auth.getToken(code);
  if (!tokens.refresh_token) return NextResponse.redirect(new URL("/settings?gmail=failed", req.url));
  auth.setCredentials(tokens);
  const profile = await google.gmail({ version: "v1", auth }).users.getProfile({ userId: "me" });

  await adminClient().from("gmail_tokens").upsert({
    user_id: user.id,
    refresh_token_enc: encrypt(tokens.refresh_token, env("TOKEN_ENCRYPTION_KEY")),
    email: profile.data.emailAddress,
  });
  await supabase.from("profiles").update({ paused_reason: null }).eq("user_id", user.id).eq("paused_reason", "gmail_disconnected");
  const res = NextResponse.redirect(new URL("/settings?gmail=connected", req.url));
  res.cookies.delete("gmail_oauth_state");
  return res;
}

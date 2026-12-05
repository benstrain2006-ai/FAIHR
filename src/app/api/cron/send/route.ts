import { NextResponse } from "next/server";
import { authorizedCron } from "@/lib/cron";
import { env } from "@/lib/env";
import { adminClient } from "@/lib/supabase/admin";
import { supabaseSenderStore } from "@/lib/store/sender";
import { runSender, type UserMailer } from "@/lib/sender/run";
import { gmailApi } from "@/lib/gmail/google";
import { sendEmail } from "@/lib/gmail/send";
import { checkReplies } from "@/lib/gmail/replies";
import { decrypt } from "@/lib/crypto";

export const maxDuration = 300; // Vercel Hobby limit; Pro allows up to 800

export async function GET(req: Request) {
  if (!authorizedCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = adminClient();
  const key = env("TOKEN_ENCRYPTION_KEY");
  const result = await runSender(new Date(), {
    store: supabaseSenderStore(db),
    async gmailFor(userId): Promise<UserMailer | null> {
      const { data } = await db.from("gmail_tokens").select("refresh_token_enc").eq("user_id", userId).maybeSingle();
      if (!data) return null;
      const api = gmailApi(decrypt(data.refresh_token_enc, key));
      return { send: (e) => sendEmail(api, e), checkReplies: (sent, own) => checkReplies(api, own, sent) };
    },
  });
  return NextResponse.json(result);
}

import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { extensionUser } from "@/lib/linkedin/auth";

export async function POST(req: Request) {
  const userId = await extensionUser(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { matchId, contactId } = (await req.json().catch(() => ({}))) as { matchId?: number; contactId?: number };
  if (!Number.isInteger(matchId) || !Number.isInteger(contactId)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await adminClient().from("outreach_drafts").update({ linkedin_sent_at: new Date().toISOString() }).eq("user_id", userId).eq("match_id", matchId).eq("contact_id", contactId);
  return NextResponse.json({ ok: true });
}

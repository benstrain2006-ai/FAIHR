"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import type { MatchStatus } from "@/lib/types";

export async function setMatchStatus(matchId: number, status: MatchStatus) {
  const { supabase, user } = await requireUser();
  await supabase.from("matches").update({ status }).eq("id", matchId).eq("user_id", user.id);
  revalidatePath("/today");
  revalidatePath("/pipeline");
}

export async function markTexted(matchId: number, contactId: number) {
  const { supabase, user } = await requireUser();
  await supabase.from("outreach_drafts").update({ texted_at: new Date().toISOString() }).eq("match_id", matchId).eq("contact_id", contactId).eq("user_id", user.id);
  revalidatePath("/today");
}

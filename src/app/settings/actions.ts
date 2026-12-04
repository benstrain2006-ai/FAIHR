"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { adminClient } from "@/lib/supabase/admin";
import { nextAutosendFields } from "@/lib/autosend";

function refresh() {
  revalidatePath("/settings");
  revalidatePath("/today");
}

// Safety settings (approval, auto-send, ramp-up start, pause) are written with the server's own key,
// after checks here; users can't change those columns directly.

export async function approveTemplate() {
  const { supabase, user } = await requireUser();
  const { data: draft } = await supabase.from("outreach_drafts").select("match_id").eq("user_id", user.id).limit(1).maybeSingle();
  if (!draft) return;
  await adminClient().from("profiles").update({ template_approved: true }).eq("user_id", user.id);
  refresh();
}

export async function setAutosend(on: boolean) {
  const { supabase, user } = await requireUser();
  const [{ data: profile }, { data: gmail }] = await Promise.all([
    supabase.from("profiles").select("template_approved, autosend_enabled, autosend_enabled_at, autosend_disabled_at").eq("user_id", user.id).single(),
    supabase.from("gmail_tokens").select("user_id").eq("user_id", user.id).maybeSingle(),
  ]);
  if (!profile) return;
  if (on && (!profile.template_approved || !gmail)) return;
  await adminClient().from("profiles").update(nextAutosendFields(profile, on, new Date())).eq("user_id", user.id);
  refresh();
}

export async function setPaused(paused: boolean) {
  const { user } = await requireUser();
  await adminClient().from("profiles").update({ paused_reason: paused ? "user_paused" : null }).eq("user_id", user.id);
  refresh();
}

export async function saveLimits(form: FormData) {
  const { supabase, user } = await requireUser();
  const dailyMax = Math.max(1, Math.min(50, Number(form.get("dailyMax")) || 50));
  const sequenceLength = Math.max(1, Math.min(4, Number(form.get("sequenceLength")) || 4));
  await supabase.from("profiles").update({ daily_max: dailyMax, sequence_length: sequenceLength }).eq("user_id", user.id);
  refresh();
}

/** Creates a sign-in code for the LinkedIn browser extension. Returned once; only its hash is stored. */
export async function createExtensionToken(): Promise<string> {
  const { user } = await requireUser();
  const { newExtensionToken } = await import("@/lib/linkedin/extension");
  const { token, hash } = newExtensionToken();
  const db = adminClient();
  await db.from("extension_tokens").delete().eq("user_id", user.id);
  await db.from("extension_tokens").insert({ token_hash: hash, user_id: user.id });
  return token;
}

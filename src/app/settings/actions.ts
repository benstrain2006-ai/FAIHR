"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";

async function updateProfile(values: Record<string, unknown>) {
  const { supabase, user } = await requireUser();
  await supabase.from("profiles").update(values).eq("user_id", user.id);
  revalidatePath("/settings");
  revalidatePath("/today");
}

export async function approveTemplate() {
  await updateProfile({ template_approved: true });
}

export async function setAutosend(on: boolean) {
  const { supabase, user } = await requireUser();
  const { data } = await supabase.from("profiles").select("autosend_enabled_at, template_approved").eq("user_id", user.id).single();
  if (on && !data?.template_approved) return;
  const { data: gmail } = await supabase.from("gmail_tokens").select("user_id").eq("user_id", user.id).maybeSingle();
  if (on && !gmail) return;
  await updateProfile({ autosend_enabled: on, ...(on && !data?.autosend_enabled_at ? { autosend_enabled_at: new Date().toISOString() } : {}) });
}

export async function setPaused(paused: boolean) {
  await updateProfile({ paused_reason: paused ? "user_paused" : null });
}

export async function saveLimits(form: FormData) {
  const dailyMax = Math.max(1, Math.min(50, Number(form.get("dailyMax")) || 50));
  const sequenceLength = Math.max(1, Math.min(4, Number(form.get("sequenceLength")) || 4));
  await updateProfile({ daily_max: dailyMax, sequence_length: sequenceLength });
}

export async function removeDoNotContact(email: string) {
  const { supabase, user } = await requireUser();
  await supabase.from("do_not_contact").delete().eq("user_id", user.id).eq("email", email);
  revalidatePath("/settings");
}

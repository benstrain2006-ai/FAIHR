"use server";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import type { Criteria } from "@/lib/types";

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

export async function saveOnboarding(form: FormData) {
  const { supabase, user } = await requireUser();
  const criteria: Criteria = {
    titles: list(form.get("titles")),
    locations: list(form.get("locations")),
    remoteOk: form.get("remoteOk") === "on",
    salaryMin: form.get("salaryMin") ? Number(form.get("salaryMin")) : undefined,
    seniority: list(form.get("seniority")),
    mustHave: list(form.get("mustHave")),
    dealBreakers: list(form.get("dealBreakers")),
  };
  const update: Record<string, unknown> = {
    criteria,
    full_name: String(form.get("fullName") ?? ""),
    timezone: String(form.get("timezone") || "America/New_York"),
  };
  const pasted = String(form.get("resumeText") ?? "").trim();
  if (pasted) update.resume_text = pasted;
  await supabase.from("profiles").update(update).eq("user_id", user.id);
  redirect("/settings");
}

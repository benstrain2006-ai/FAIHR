import { NextResponse } from "next/server";
import { userClient } from "@/lib/supabase/server";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  if (code) {
    const supabase = await userClient();
    const { data } = await supabase.auth.exchangeCodeForSession(code);
    if (data.user) {
      const { data: profile } = await supabase.from("profiles").select("resume_text").eq("user_id", data.user.id).maybeSingle();
      if (!profile) await supabase.from("profiles").insert({ user_id: data.user.id, full_name: data.user.user_metadata?.full_name ?? null });
      return NextResponse.redirect(new URL(profile?.resume_text ? "/today" : "/onboarding", req.url));
    }
  }
  return NextResponse.redirect(new URL("/login", req.url));
}

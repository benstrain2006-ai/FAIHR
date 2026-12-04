import { NextResponse } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { extractResumeText } from "@/lib/resume";

export async function POST(req: Request) {
  const { supabase, user } = await requireUser();
  const form = await req.formData();
  const file = form.get("resume");
  if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "No file" }, { status: 400 });
  if (file.size > 4 * 1024 * 1024 || file.type !== "application/pdf") return NextResponse.json({ ok: false, error: "PDF under 4 MB only" }, { status: 400 });
  const buf = Buffer.from(await file.arrayBuffer());
  await supabase.storage.from("resumes").upload(`${user.id}/original.pdf`, buf, { contentType: "application/pdf", upsert: true });
  const { text, ok } = await extractResumeText(buf);
  if (ok) await supabase.from("profiles").update({ resume_text: text }).eq("user_id", user.id);
  return NextResponse.json({ ok });
}

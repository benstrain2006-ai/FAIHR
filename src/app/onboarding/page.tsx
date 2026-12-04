"use client";
import { useEffect, useState } from "react";
import { saveOnboarding } from "./actions";

const MAX_BYTES = 4 * 1024 * 1024;

export default function OnboardingPage() {
  const [resumeState, setResumeState] = useState<"none" | "uploading" | "ok" | "paste">("none");
  const [tz, setTz] = useState("America/New_York");
  useEffect(() => setTz(Intl.DateTimeFormat().resolvedOptions().timeZone), []);

  async function upload(file: File) {
    if (file.size > MAX_BYTES) return setResumeState("paste");
    setResumeState("uploading");
    try {
      const body = new FormData();
      body.append("resume", file);
      const res = await fetch("/api/onboarding/resume", { method: "POST", body });
      const { ok } = await res.json();
      setResumeState(ok ? "ok" : "paste");
    } catch {
      // Too big, session expired, storage error: any failure falls back to pasting.
      setResumeState("paste");
    }
  }

  const field = "w-full rounded border p-2";
  return (
    <main className="mx-auto max-w-xl p-8 space-y-6">
      <h1 className="text-2xl font-semibold">Set up your search</h1>
      <section className="space-y-2">
        <h2 className="font-medium">1. Your resume (PDF)</h2>
        <input type="file" accept="application/pdf" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        {resumeState === "uploading" && <p className="text-sm">Reading your resume…</p>}
        {resumeState === "ok" && <p className="text-sm text-green-700">Got it.</p>}
        {resumeState === "paste" && <p className="text-sm text-amber-700">We couldn&apos;t read that PDF (it may be a scan, or over 4 MB). Paste your resume text below instead.</p>}
        {resumeState === "none" && <button type="button" className="text-sm underline" onClick={() => setResumeState("paste")}>No PDF? Paste your resume instead</button>}
      </section>
      <form action={saveOnboarding} className="space-y-3">
        {resumeState === "paste" && <textarea name="resumeText" required rows={10} className={field} placeholder="Paste your resume here" />}
        <h2 className="font-medium">2. What you&apos;re looking for</h2>
        <input name="fullName" required className={field} placeholder="Your full name (used to sign emails)" />
        <input name="titles" required className={field} placeholder="Job titles, comma separated (e.g. Product Designer, UX Designer)" />
        <input name="locations" className={field} placeholder="Locations, comma separated (e.g. New York, Austin)" />
        <label className="flex items-center gap-2"><input type="checkbox" name="remoteOk" defaultChecked /> Open to remote</label>
        <input name="salaryMin" type="number" className={field} placeholder="Minimum salary (optional)" />
        <input name="seniority" className={field} placeholder="Seniority (e.g. mid, senior)" />
        <input name="mustHave" className={field} placeholder="Must-have keywords (optional)" />
        <input name="dealBreakers" className={field} placeholder="Deal-breaker words (e.g. unpaid, commission only)" />
        <input type="hidden" name="timezone" value={tz} />
        <button className="rounded bg-black px-4 py-2 text-white" disabled={resumeState === "none" || resumeState === "uploading"}>Save and continue</button>
      </form>
    </main>
  );
}

import { requireUser } from "@/lib/supabase/server";
import { smsLink } from "@/lib/links";
import { PAUSE_REASONS } from "@/lib/pause";
import { MATCH_THRESHOLD } from "@/lib/match/score";
import { markTexted, setMatchStatus } from "./actions";
import { CopyButton } from "@/components/CopyButton";

const DAY = 86_400_000;

export default async function TodayPage() {
  const { supabase, user } = await requireUser();
  const since = new Date(Date.now() - DAY).toISOString();
  const [{ data: profile }, { data: sent }, { data: texts }, { data: toApply }] = await Promise.all([
    supabase.from("profiles").select("paused_reason, autosend_enabled").eq("user_id", user.id).single(),
    supabase.from("messages").select("id, step, subject, sent_at, contacts(full_name, title), matches(postings(title, companies(name)))").eq("status", "sent").gte("sent_at", since).order("sent_at", { ascending: false }),
    supabase.from("outreach_drafts").select("match_id, contact_id, text_message, contacts!inner(full_name, title, phone), matches(postings(title, companies(name)))").is("texted_at", null).not("contacts.phone", "is", null).limit(20),
    supabase.from("matches").select("id, score, cover_letter, postings(title, apply_url, companies(name))").eq("status", "saved").gte("score", MATCH_THRESHOLD).not("cover_letter", "is", null).order("score", { ascending: false }).limit(20),
  ]);
  const pause = profile?.paused_reason ? PAUSE_REASONS[profile.paused_reason] : null;
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const job = (m: any) => `${m?.postings?.title ?? ""} at ${m?.postings?.companies?.name ?? ""}`;

  return (
    <main className="mx-auto max-w-3xl p-8 space-y-8">
      {pause && (
        <div className="rounded border border-amber-300 bg-amber-50 p-4 text-amber-900">
          {pause.message} {pause.fix && <a className="underline" href={pause.fix.href}>{pause.fix.label}</a>}
        </div>
      )}
      {!profile?.autosend_enabled && <div className="rounded border bg-white p-4">Automatic sending is off. <a className="underline" href="/settings">Turn it on in Settings.</a></div>}

      <section>
        <h2 className="mb-2 text-lg font-semibold">Sent in the last 24 hours ({sent?.length ?? 0})</h2>
        <ul className="divide-y rounded border bg-white">
          {sent?.map((m: any) => (
            <li key={m.id} className="p-3 text-sm">
              <b>{m.contacts?.full_name}</b> ({m.contacts?.title}) · {job(m.matches)} · {m.step === 1 ? "first email" : `follow-up ${m.step - 1}`}
            </li>
          ))}
          {!sent?.length && <li className="p-3 text-sm text-gray-500">Nothing yet today.</li>}
        </ul>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">Texts to send</h2>
        <p className="mb-2 text-sm text-gray-600">Tap to open your phone&apos;s Messages app with the text ready, then press send.</p>
        <ul className="divide-y rounded border bg-white">
          {texts?.map((t: any) => (
            <li key={`${t.match_id}-${t.contact_id}`} className="flex items-center justify-between gap-3 p-3 text-sm">
              <span><b>{t.contacts.full_name}</b> · {job(t.matches)}<br /><span className="text-gray-600">{t.text_message}</span></span>
              <span className="flex shrink-0 gap-2">
                <a className="rounded bg-black px-3 py-1 text-white" href={smsLink(t.contacts.phone, t.text_message)}>Send text</a>
                <form action={markTexted.bind(null, t.match_id, t.contact_id)}><button className="rounded border px-3 py-1">Done</button></form>
              </span>
            </li>
          ))}
          {!texts?.length && <li className="p-3 text-sm text-gray-500">No texts waiting.</li>}
        </ul>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">Applications to submit</h2>
        <p className="mb-2 text-sm text-gray-600">Your resume has been tailored to each job. Copy the cover letter, open the application, and submit.</p>
        <ul className="divide-y rounded border bg-white">
          {toApply?.map((m: any) => (
            <li key={m.id} className="flex items-center justify-between gap-3 p-3 text-sm">
              <span><b>{job(m)}</b> · fit {m.score}</span>
              <span className="flex shrink-0 gap-2">
                <CopyButton text={m.cover_letter} label="Copy cover letter" />
                <a className="rounded bg-black px-3 py-1 text-white" href={m.postings?.apply_url} target="_blank" rel="noreferrer">Apply</a>
                <form action={setMatchStatus.bind(null, m.id, "applied")}><button className="rounded border px-3 py-1">Mark applied</button></form>
              </span>
            </li>
          ))}
          {!toApply?.length && <li className="p-3 text-sm text-gray-500">No new matches waiting.</li>}
        </ul>
      </section>
    </main>
  );
}

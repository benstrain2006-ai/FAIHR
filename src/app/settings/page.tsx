import { requireUser } from "@/lib/supabase/server";
import { OPT_OUT_LINE } from "@/lib/drafts/draft";
import { PAUSE_REASONS } from "@/lib/pause";
import { approveTemplate, saveLimits } from "./actions";
import { SettingsClient } from "./SettingsClient";
import { ExtensionToken } from "@/components/ExtensionToken";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const { gmail: gmailResult } = await searchParams;
  const { supabase, user } = await requireUser();
  const [{ data: profile }, { data: gmail }, { data: sample }, { data: dnc }] = await Promise.all([
    supabase.from("profiles").select("*").eq("user_id", user.id).single(),
    supabase.from("gmail_tokens").select("email").eq("user_id", user.id).maybeSingle(),
    supabase.from("outreach_drafts").select("subject, email, followups").eq("user_id", user.id).limit(1).maybeSingle(),
    supabase.from("do_not_contact").select("email").eq("user_id", user.id).order("created_at", { ascending: false }),
  ]);
  const pause = profile?.paused_reason ? PAUSE_REASONS[profile.paused_reason] : null;
  const card = "rounded border bg-white p-5 space-y-3";

  return (
    <main className="mx-auto max-w-2xl p-8 space-y-6">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <section className={card}>
        <h2 className="font-medium">1. Gmail</h2>
        {gmailResult === "missing_permissions" && <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">Please connect again and leave both boxes ticked: FAIHR needs to send email and to see replies so it can stop following up.</p>}
        {gmailResult === "failed" && <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">That didn&apos;t work. Please try connecting again.</p>}
        {gmail ? <p>Sending from <b>{gmail.email}</b>.</p> : <p>Connect the Gmail account FAIHR should send from.</p>}
        <a className="inline-block rounded bg-black px-4 py-2 text-white" href="/api/gmail/connect">{gmail ? "Reconnect Gmail" : "Connect Gmail"}</a>
      </section>

      <section className={card}>
        <h2 className="font-medium">2. Your email style</h2>
        {sample ? (
          <>
            <p className="text-sm text-gray-600">Here&apos;s a real draft for one of your matches. Every email is written fresh for each person, in this style.</p>
            <div className="rounded bg-gray-50 p-3 text-sm whitespace-pre-wrap"><b>Subject: {sample.subject}</b>{"\n\n"}{sample.email}</div>
            <details className="text-sm"><summary>Follow-ups (sent on days 4, 9 and 16 if there&apos;s no reply)</summary>
              {(sample.followups as string[]).map((f, i) => <div key={i} className="mt-2 rounded bg-gray-50 p-3 whitespace-pre-wrap">{f}</div>)}
            </details>
          </>
        ) : (
          <p className="text-sm text-gray-600">Your first drafts appear after tomorrow morning&apos;s job search. Every email ends with: &ldquo;{OPT_OUT_LINE}&rdquo;</p>
        )}
        {profile?.template_approved ? <p className="text-green-700">Approved.</p> : (
          <form action={approveTemplate}><button className="rounded bg-black px-4 py-2 text-white" disabled={!sample}>Approve this style</button></form>
        )}
      </section>

      <section className={card}>
        <h2 className="font-medium">3. Automatic sending</h2>
        {pause && <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">{pause.message}</p>}
        <SettingsClient gmailEmail={gmail?.email ?? null} templateApproved={!!profile?.template_approved} autosendEnabled={!!profile?.autosend_enabled} paused={!!profile?.paused_reason} />
        <form action={saveLimits} className="space-y-2 text-sm">
          <label className="block">New hiring managers per day (max 50; starts at 15 and ramps up over two weeks)
            <input name="dailyMax" type="number" min={1} max={50} defaultValue={profile?.daily_max ?? 50} className="ml-2 w-20 rounded border p-1" />
          </label>
          <label className="block">Emails per person (1 to 4)
            <input name="sequenceLength" type="number" min={1} max={4} defaultValue={profile?.sequence_length ?? 4} className="ml-2 w-20 rounded border p-1" />
          </label>
          <button className="rounded border px-3 py-1">Save</button>
        </form>
      </section>

      <section className={card}>
        <h2 className="font-medium">LinkedIn extension</h2>
        <p className="text-sm text-gray-600">The FAIHR extension opens each hiring manager&apos;s LinkedIn profile and fills in your message when you click Fill. You click Send yourself, at your own pace. Keep it to a few dozen a day: LinkedIn limits connection requests and may restrict accounts that look automated.</p>
        <ExtensionToken />
      </section>

      <section className={card}>
        <h2 className="font-medium">Do not contact</h2>
        {dnc?.length ? (
          <ul className="text-sm">
            {dnc.map((d) => (
              <li key={d.email}>
                {d.email}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-gray-600">People who ask not to be contacted are added here automatically.</p>}
      </section>
    </main>
  );
}

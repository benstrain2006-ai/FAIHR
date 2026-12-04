import { requireUser } from "@/lib/supabase/server";
import { MATCH_THRESHOLD } from "@/lib/match/score";
import type { MatchStatus } from "@/lib/types";
import { StatusSelect } from "./StatusSelect";

const COLUMNS: { status: MatchStatus; label: string }[] = [
  { status: "saved", label: "Saved" },
  { status: "applied", label: "Applied" },
  { status: "contacted", label: "Contacted" },
  { status: "replied", label: "Replied" },
  { status: "interview", label: "Interview" },
  { status: "offer", label: "Offer" },
  { status: "rejected", label: "Rejected" },
];

export default async function PipelinePage() {
  const { supabase } = await requireUser();
  const { data } = await supabase
    .from("matches")
    .select("id, score, status, reasons, postings(title, companies(name)), messages(status, sent_at, contacts(full_name))")
    .gte("score", MATCH_THRESHOLD)
    .order("score", { ascending: false })
    .limit(500);
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const rows = (data ?? []) as any[];

  return (
    <main className="overflow-x-auto p-6">
      <div className="flex min-w-max gap-4">
        {COLUMNS.map((col) => {
          const cards = rows.filter((r) => r.status === col.status);
          return (
            <section key={col.status} className="w-64 shrink-0">
              <h2 className="mb-2 text-sm font-semibold">{col.label} <span className="text-gray-500">({cards.length})</span></h2>
              <div className="space-y-2">
                {cards.map((r) => {
                  const last = [...(r.messages ?? [])].filter((m: any) => m.sent_at).sort((a: any, b: any) => b.sent_at.localeCompare(a.sent_at))[0];
                  return (
                    <article key={r.id} className="rounded border bg-white p-3 text-sm space-y-1">
                      <div className="font-medium">{r.postings?.companies?.name}</div>
                      <div>{r.postings?.title}</div>
                      <div className="text-gray-500">Fit {r.score}{last ? ` · last emailed ${last.contacts?.full_name}` : ""}</div>
                      <StatusSelect matchId={r.id} status={r.status} />
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}

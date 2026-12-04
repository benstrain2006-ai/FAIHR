"use client";
import { setMatchStatus } from "@/app/today/actions";
import type { MatchStatus } from "@/lib/types";

const OPTIONS: MatchStatus[] = ["saved", "applied", "contacted", "replied", "interview", "offer", "rejected"];

export function StatusSelect({ matchId, status }: { matchId: number; status: MatchStatus }) {
  return (
    <select className="w-full rounded border p-1" defaultValue={status} onChange={(e) => setMatchStatus(matchId, e.target.value as MatchStatus)}>
      {OPTIONS.map((o) => <option key={o} value={o}>{o[0].toUpperCase() + o.slice(1)}</option>)}
    </select>
  );
}

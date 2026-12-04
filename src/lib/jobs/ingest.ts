import type { Ats, Company, Posting } from "@/lib/types";
import { fetchGreenhouse } from "./sources/greenhouse";
import { fetchLever } from "./sources/lever";
import { fetchAshby } from "./sources/ashby";

export interface PostingStore {
  upsert(company: Company, postings: Posting[]): Promise<{ inserted: number; updated: number }>;
}

export type Fetchers = Record<Ats, (token: string) => Promise<Posting[]>>;
export const defaultFetchers: Fetchers = { greenhouse: fetchGreenhouse, lever: fetchLever, ashby: fetchAshby };

export async function ingestAll(deps: { companies: Company[]; store: PostingStore; fetchers?: Fetchers; concurrency?: number }) {
  const fetchers = deps.fetchers ?? defaultFetchers;
  const result = { inserted: 0, updated: 0, failed: [] as string[] };
  const queue = deps.companies.filter((c) => c.ats && c.boardToken);
  const worker = async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      try {
        const postings = await fetchers[c.ats!](c.boardToken!);
        const r = await deps.store.upsert(c, postings);
        result.inserted += r.inserted;
        result.updated += r.updated;
      } catch (err) {
        console.warn(`job board failed for ${c.domain}:`, (err as Error).message);
        result.failed.push(c.domain);
      }
    }
  };
  await Promise.all(Array.from({ length: deps.concurrency ?? 8 }, worker));
  return result;
}

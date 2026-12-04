import type { Posting } from "@/lib/types";
import { getJson, looksRemote, salaryFromText, stripHtml } from "../text";

interface GhJob { id: number; title: string; location?: { name?: string }; absolute_url: string; first_published?: string | null; updated_at?: string; content?: string }

export async function fetchGreenhouse(token: string): Promise<Posting[]> {
  const data = (await getJson(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`)) as { jobs: GhJob[] };
  return data.jobs.map((j) => {
    const description = stripHtml(j.content ?? "");
    const location = j.location?.name ?? null;
    const salary = salaryFromText(description);
    return {
      externalId: String(j.id),
      title: j.title,
      location,
      remote: looksRemote(location),
      salaryMin: salary.min,
      salaryMax: salary.max,
      description,
      applyUrl: j.absolute_url,
      postedAt: j.first_published ?? j.updated_at ?? null,
    };
  });
}

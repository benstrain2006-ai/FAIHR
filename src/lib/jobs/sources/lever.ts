import type { Posting } from "@/lib/types";
import { getJson, looksRemote } from "../text";

interface LeverPosting {
  id: string; text: string; categories?: { location?: string }; hostedUrl: string; applyUrl?: string; createdAt?: number;
  descriptionPlain?: string; workplaceType?: string; salaryRange?: { min?: number; max?: number; interval?: string };
}

export async function fetchLever(site: string): Promise<Posting[]> {
  const data = (await getJson(`https://api.lever.co/v0/postings/${site}?mode=json`)) as LeverPosting[];
  return data.map((p) => {
    const location = p.categories?.location ?? null;
    const yearly = p.salaryRange && (!p.salaryRange.interval || p.salaryRange.interval.includes("year"));
    return {
      externalId: p.id,
      title: p.text,
      location,
      remote: p.workplaceType === "remote" || looksRemote(location),
      salaryMin: yearly ? p.salaryRange?.min ?? null : null,
      salaryMax: yearly ? p.salaryRange?.max ?? null : null,
      description: p.descriptionPlain ?? "",
      applyUrl: p.applyUrl ?? p.hostedUrl,
      postedAt: p.createdAt ? new Date(p.createdAt).toISOString() : null,
    };
  });
}

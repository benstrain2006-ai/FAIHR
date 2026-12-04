import type { Posting } from "@/lib/types";
import { getJson, looksRemote } from "../text";

interface AshbyJob {
  id: string; title: string; location?: string; isRemote?: boolean; jobUrl: string; applyUrl?: string; publishedAt?: string; descriptionPlain?: string;
  compensation?: { summaryComponents?: { compensationType?: string; minValue?: number; maxValue?: number }[] };
}

export async function fetchAshby(board: string): Promise<Posting[]> {
  const data = (await getJson(`https://api.ashbyhq.com/posting-api/job-board/${board}?includeCompensation=true`)) as { jobs: AshbyJob[] };
  return data.jobs.map((j) => {
    const salary = j.compensation?.summaryComponents?.find((c) => c.compensationType === "Salary");
    return {
      externalId: j.id,
      title: j.title,
      location: j.location ?? null,
      remote: Boolean(j.isRemote) || looksRemote(j.location),
      salaryMin: salary?.minValue ?? null,
      salaryMax: salary?.maxValue ?? null,
      description: j.descriptionPlain ?? "",
      applyUrl: j.applyUrl ?? j.jobUrl,
      postedAt: j.publishedAt ?? null,
    };
  });
}

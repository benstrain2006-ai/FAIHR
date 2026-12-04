import type { Criteria, Posting } from "@/lib/types";

const has = (hay: string, needle: string) => hay.toLowerCase().includes(needle.toLowerCase());

/** Cheap yes/no checks run before any AI scoring. */
export function passesFilters(p: Posting, c: Criteria): boolean {
  if (c.titles.length && !c.titles.some((t) => has(p.title, t))) return false;

  const locationOk =
    c.locations.length === 0 || (p.remote && c.remoteOk) || c.locations.some((l) => has(p.location ?? "", l));
  if (!locationOk) return false;
  if (p.remote && !c.remoteOk && c.locations.length && !c.locations.some((l) => has(p.location ?? "", l))) return false;

  const text = `${p.title} ${p.description}`;
  if (c.dealBreakers.some((d) => has(text, d))) return false;
  if (c.mustHave.some((m) => !has(text, m))) return false;
  if (c.salaryMin && p.salaryMax !== null && p.salaryMax < c.salaryMin) return false;
  return true;
}

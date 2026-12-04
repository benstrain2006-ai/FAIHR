import type { Contact } from "@/lib/types";
import type { ContactProvider } from "./provider";

const BASE = "https://api.peopledatalabs.com/v5";

const DEPARTMENTS: [RegExp, string][] = [
  [/design|ux|ui\b/i, "design"],
  [/product manager|product owner|\bpm\b/i, "product"],
  [/engineer|developer|data|software|devops|sre|scientist|architect/i, "engineering"],
  [/sales|account executive|business development|\bsdr\b|\bbdr\b|account manager/i, "sales"],
  [/marketing|growth|brand|content|seo/i, "marketing"],
  [/finance|accounting|controller|fp&a/i, "finance"],
  [/operations|ops\b|supply chain|logistics/i, "operations"],
];

export function departmentFor(title: string): string | null {
  return DEPARTMENTS.find(([re]) => re.test(title))?.[1] ?? null;
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

interface PdlPerson { full_name?: string; job_title?: string; work_email?: string | null; mobile_phone?: string | null; location_name?: string | null; linkedin_url?: string | null }

export function pdlProvider(apiKey: string): ContactProvider {
  return {
    async findHiringManagers(company, department) {
      const managers: Record<string, unknown>[] = [{ terms: { job_title_levels: ["manager", "director", "vp"] } }];
      if (department) managers.push({ term: { job_title_role: department } });
      const query = {
        bool: {
          must: [{ term: { job_company_website: company.domain } }],
          should: [{ bool: { must: managers } }, { term: { job_title_role: "human_resources" } }],
          minimum_should_match: 1,
        },
      };
      const res = await fetch(`${BASE}/person/search`, {
        method: "POST",
        headers: { "X-Api-Key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ query, size: 3 }),
      });
      if (res.status === 404) return [];
      if (!res.ok) throw new Error(`PDL person search failed: ${res.status}`);
      const body = (await res.json()) as { data?: PdlPerson[] };
      return (body.data ?? [])
        .filter((p) => p.full_name)
        .map((p, i): Contact => ({
          fullName: titleCase(p.full_name!),
          title: p.job_title ?? null,
          email: typeof p.work_email === "string" ? p.work_email : null,
          emailStatus: null,
          phone: typeof p.mobile_phone === "string" ? p.mobile_phone : null,
          linkedinUrl: typeof p.linkedin_url === "string" ? (p.linkedin_url.startsWith("http") ? p.linkedin_url : `https://www.${p.linkedin_url}`) : null,
          location: p.location_name ?? null,
          source: "pdl",
          rank: i + 1,
        }));
    },
  };
}

export async function fetchCompanyAbout(apiKey: string, domain: string): Promise<string | null> {
  const res = await fetch(`${BASE}/company/enrich?website=${encodeURIComponent(domain)}`, { headers: { "X-Api-Key": apiKey } });
  if (!res.ok) return null;
  const c = (await res.json()) as { summary?: string; industry?: string; size?: string };
  const parts = [c.summary, c.industry && `Industry: ${c.industry}.`, c.size && `Size: ${c.size} employees.`].filter(Boolean);
  return parts.length ? parts.join(" ") : null;
}

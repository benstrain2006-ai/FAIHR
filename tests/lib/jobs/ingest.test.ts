import { describe, it, expect, vi } from "vitest";
import { ingestAll, type PostingStore } from "@/lib/jobs/ingest";
import type { Company, Posting } from "@/lib/types";

const posting = (id: string): Posting => ({ externalId: id, title: "T", location: null, remote: false, salaryMin: null, salaryMax: null, description: "", applyUrl: "u", postedAt: null });

function memoryStore(): PostingStore & { rows: Map<string, Posting> } {
  const rows = new Map<string, Posting>();
  return {
    rows,
    async upsert(company: Company, postings: Posting[]) {
      let inserted = 0;
      for (const p of postings) {
        const key = `${company.domain}:${p.externalId}`;
        if (!rows.has(key)) inserted++;
        rows.set(key, p);
      }
      return { inserted, updated: postings.length - inserted };
    },
  };
}

const companies: Company[] = [
  { name: "Acme", domain: "acme.com", ats: "greenhouse", boardToken: "acme" },
  { name: "Gone", domain: "gone.com", ats: "lever", boardToken: "gone" },
];

describe("ingestAll", () => {
  it("is idempotent: the second run inserts nothing new", async () => {
    const store = memoryStore();
    const fetchers = { greenhouse: vi.fn().mockResolvedValue([posting("1"), posting("2")]), lever: vi.fn().mockResolvedValue([]), ashby: vi.fn() };
    const first = await ingestAll({ companies, store, fetchers });
    const second = await ingestAll({ companies, store, fetchers });
    expect(first.inserted).toBe(2);
    expect(second.inserted).toBe(0);
    expect(second.updated).toBe(2);
  });

  it("keeps going when one company's board fails", async () => {
    const store = memoryStore();
    const fetchers = { greenhouse: vi.fn().mockResolvedValue([posting("1")]), lever: vi.fn().mockRejectedValue(new Error("Lever 404")), ashby: vi.fn() };
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = await ingestAll({ companies, store, fetchers });
    expect(out.inserted).toBe(1);
    expect(out.failed).toEqual(["gone.com"]);
    expect(log).toHaveBeenCalled();
  });
});

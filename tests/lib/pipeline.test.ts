import { describe, it, expect, vi } from "vitest";
import { runPipeline, limitsFromEnv, type PipelineStore } from "@/lib/pipeline";
import type { Company, Contact, Criteria, Posting } from "@/lib/types";

const NOW = new Date("2026-12-07T06:00:00Z");
const criteria: Criteria = { titles: ["Designer"], locations: [], remoteOk: true, seniority: [], mustHave: [], dealBreakers: [] };
const posting = (id: number, title: string, companyId = 1): Posting & { id: number; companyId: number } => ({ id, companyId, externalId: String(id), title, location: null, remote: true, salaryMin: null, salaryMax: null, description: "d", applyUrl: "u", postedAt: null });

function fakeStore(postings: (Posting & { id: number; companyId: number })[]) {
  const queued: { userId: string; contactId: number; matchId: number; step: number; notBefore: Date }[] = [];
  const matches: { id: number; userId: string; postingId: number; score: number }[] = [];
  let contactSeq = 100;
  const store: PipelineStore = {
    listCompanies: async () => [{ id: 1, name: "Acme", domain: "acme.com", ats: "greenhouse", boardToken: "acme" }],
    postingStore: { upsert: async () => ({ inserted: 0, updated: 0 }) },
    listActiveProfiles: async () => [{ userId: "u1", fullName: "Ben", resume: "resume text", criteria }],
    unscoredPostings: async () => postings,
    saveMatch: async (userId, postingId, score) => { const id = matches.length + 1; matches.push({ id, userId, postingId, score }); return id; },
    getCompany: async (id): Promise<Company & { id: number }> => ({ id, name: "Acme", domain: "acme.com", about: "About Acme" }),
    setCompanyAbout: async () => {},
    contactCache: { get: async () => null, put: async (_c, _d, cs: Contact[]) => cs.map((c) => ({ ...c, id: contactSeq++ })) },
    saveMaterials: async () => {},
    saveDraft: async () => {},
    queueFirstEmail: async (q) => { if (!queued.some((x) => x.userId === q.userId && x.contactId === q.contactId && x.step === 1)) queued.push({ ...q, step: 1 }); },
  };
  return { store, queued, matches };
}

const twoContacts: Contact[] = [
  { fullName: "Maya Lee", title: "Design Director", email: "maya@acme.com", emailStatus: null, phone: null, location: null, source: "pdl" },
  { fullName: "Sam Roe", title: "Recruiter", email: "sam@acme.com", emailStatus: null, phone: null, location: null, source: "pdl" },
];

function deps(store: PipelineStore, scores: Record<string, number>) {
  return {
    store,
    now: () => NOW,
    ingest: vi.fn().mockResolvedValue({ inserted: 2, updated: 0, failed: [] }),
    score: vi.fn(async (_r: string, p: Posting) => ({ score: scores[p.title] ?? 0, reasons: "r" })),
    contactDeps: { provider: { findHiringManagers: vi.fn().mockResolvedValue(twoContacts) }, findEmail: vi.fn(), verify: vi.fn().mockResolvedValue("valid") },
    fetchAbout: vi.fn().mockResolvedValue(null),
    tailor: vi.fn().mockResolvedValue({ text: "tailored", pdf: Buffer.from("%PDF"), tailored: true }),
    coverLetter: vi.fn().mockResolvedValue("letter"),
    draft: vi.fn().mockResolvedValue({ subject: "s", email: "e", followups: ["a", "b", "c"], text: "t" }),
  };
}

describe("runPipeline", () => {
  it("respects lower per-run limits, so a first test run stays cheap", async () => {
    const { store } = fakeStore([posting(1, "Product Designer"), posting(2, "UX Designer"), posting(3, "Lead Designer")]);
    const d = { ...deps(store, { "Product Designer": 90, "UX Designer": 80, "Lead Designer": 70 }), limits: { scored: 2, drafted: 1 } };
    const out = await runPipeline(d);
    expect(d.score).toHaveBeenCalledTimes(2);
    expect(d.tailor).toHaveBeenCalledTimes(1);
    expect(out.matches).toBe(1);
  });

  it("without contact-data keys, still tailors materials but skips contacts and outreach", async () => {
    const { store, queued } = fakeStore([posting(1, "Product Designer")]);
    const d = { ...deps(store, { "Product Designer": 90 }), contactDeps: null, fetchAbout: null };
    const out = await runPipeline(d);
    expect(d.tailor).toHaveBeenCalledTimes(1);
    expect(d.coverLetter).toHaveBeenCalledTimes(1);
    expect(d.draft).not.toHaveBeenCalled();
    expect(queued).toHaveLength(0);
    expect(out.matches).toBe(1);
  });

  it("reads limits from env, capped at the built-in maximums", () => {
    expect(limitsFromEnv({})).toEqual({ scored: 300, drafted: 60 });
    expect(limitsFromEnv({ PIPELINE_MAX_SCORED: "20", PIPELINE_MAX_DRAFTED: "3" })).toEqual({ scored: 20, drafted: 3 });
    expect(limitsFromEnv({ PIPELINE_MAX_SCORED: "9999", PIPELINE_MAX_DRAFTED: "abc" })).toEqual({ scored: 300, drafted: 60 });
  });

  it("scores postings that pass filters, and queues outreach only for good matches", async () => {
    const { store, queued, matches } = fakeStore([posting(1, "Product Designer"), posting(2, "Account Executive"), posting(3, "UX Designer")]);
    const d = deps(store, { "Product Designer": 85, "UX Designer": 40 });
    const out = await runPipeline(d);
    expect(d.score).toHaveBeenCalledTimes(2); // Account Executive filtered out before scoring
    expect(matches.map((m) => m.score)).toEqual([85, 40]);
    expect(out.matches).toBe(1);
    expect(queued.filter((q) => q.matchId === 1)).toHaveLength(2);
    expect(d.tailor).toHaveBeenCalledTimes(1);
  });

  it("staggers contacts at one company a week apart", async () => {
    const { store, queued } = fakeStore([posting(1, "Product Designer")]);
    await runPipeline(deps(store, { "Product Designer": 90 }));
    const days = queued.map((q) => Math.round((q.notBefore.getTime() - NOW.getTime()) / 86400000));
    expect(days).toEqual([0, 7]);
  });

  it("queues a contact once even when two postings at the company match, using the best match", async () => {
    const { store, queued } = fakeStore([posting(1, "UX Designer"), posting(2, "Product Designer")]);
    await runPipeline(deps(store, { "UX Designer": 70, "Product Designer": 95 }));
    const forMaya = queued.filter((q) => q.contactId === 100);
    expect(forMaya).toHaveLength(1);
    expect(forMaya[0].matchId).toBe(2); // the 95-score match was saved second (id 2) and wins
  });

  it("skips contacts without an email for email outreach", async () => {
    const { store, queued } = fakeStore([posting(1, "Product Designer")]);
    const d = deps(store, { "Product Designer": 90 });
    d.contactDeps.provider.findHiringManagers.mockResolvedValue([{ ...twoContacts[0], email: null }]);
    d.contactDeps.findEmail.mockResolvedValue(null);
    await runPipeline(d);
    expect(queued).toHaveLength(0);
  });

  it("keeps going when one user's drafting fails", async () => {
    const { store } = fakeStore([posting(1, "Product Designer")]);
    const d = deps(store, { "Product Designer": 90 });
    d.draft.mockRejectedValue(new Error("Could not draft outreach"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(runPipeline(d)).resolves.toBeDefined();
  });
});

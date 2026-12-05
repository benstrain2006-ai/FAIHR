import type { Company, Contact, Criteria, EmailStatus, Posting } from "@/lib/types";
import type { PostingStore } from "@/lib/jobs/ingest";
import { passesFilters } from "@/lib/match/filters";
import { MATCH_THRESHOLD } from "@/lib/match/score";
import { getContacts, type ContactCache } from "@/lib/contacts/lookup";
import type { ContactProvider } from "@/lib/contacts/provider";
import type { OutreachDraft, OutreachInput } from "@/lib/drafts/draft";

/** Max postings scored and matches drafted per user per run, to bound AI and data costs. */
export const MAX_SCORED_PER_RUN = 300;
export const MAX_DRAFTED_PER_RUN = 60;
export const CONTACT_STAGGER_DAYS = 7;
export const SCORE_CONCURRENCY = 5;

export interface RunLimits { scored: number; drafted: number }

/** PIPELINE_MAX_SCORED / PIPELINE_MAX_DRAFTED can lower the per-run limits (e.g. for a cheap first test), never raise them. */
export function limitsFromEnv(e: Record<string, string | undefined>): RunLimits {
  const pick = (v: string | undefined, max: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 && n <= max ? n : max;
  };
  return { scored: pick(e.PIPELINE_MAX_SCORED, MAX_SCORED_PER_RUN), drafted: pick(e.PIPELINE_MAX_DRAFTED, MAX_DRAFTED_PER_RUN) };
}
const DAY = 86_400_000;

export type StoredPosting = Posting & { id: number; companyId: number };

export interface ActiveProfile { userId: string; fullName: string; resume: string; criteria: Criteria }

export interface PipelineStore {
  listCompanies(): Promise<Company[]>;
  postingStore: PostingStore;
  listActiveProfiles(): Promise<ActiveProfile[]>;
  /** Recent postings this user hasn't been scored against yet. */
  unscoredPostings(userId: string): Promise<StoredPosting[]>;
  saveMatch(userId: string, postingId: number, score: number, reasons: string): Promise<number>;
  getCompany(id: number): Promise<Company & { id: number }>;
  setCompanyAbout(id: number, about: string | null): Promise<void>;
  contactCache: ContactCache;
  saveMaterials(userId: string, matchId: number, m: { coverLetter: string | null; tailoredText: string; pdf: Buffer }): Promise<void>;
  saveDraft(userId: string, matchId: number, contactId: number, d: OutreachDraft): Promise<void>;
  /** Inserts step 1 for (user, contact) unless it already exists. */
  queueFirstEmail(q: { userId: string; contactId: number; matchId: number; subject: string; body: string; notBefore: Date }): Promise<void>;
}

export interface PipelineDeps {
  store: PipelineStore;
  now: () => Date;
  ingest: (companies: Company[], store: PostingStore) => Promise<{ inserted: number }>;
  score: (resume: string, p: Posting, c: Criteria) => Promise<{ score: number; reasons: string }>;
  /** null until the People Data Labs and Hunter keys are set: materials are still made, but no contacts or outreach. */
  contactDeps: null | { provider: ContactProvider; findEmail: (name: string, domain: string) => Promise<string | null>; verify: (email: string) => Promise<EmailStatus> };
  fetchAbout: null | ((domain: string) => Promise<string | null>);
  tailor: (resume: string, p: Posting) => Promise<{ text: string; pdf: Buffer }>;
  coverLetter: (resume: string, p: Posting, companyName: string) => Promise<string | null>;
  draft: (i: OutreachInput) => Promise<OutreachDraft>;
  limits?: RunLimits;
}

export async function runPipeline(d: PipelineDeps) {
  const totals = { postings: 0, matches: 0, contacts: 0 };
  const ingested = await d.ingest(await d.store.listCompanies(), d.store.postingStore);
  totals.postings = ingested.inserted;

  for (const profile of await d.store.listActiveProfiles()) {
    try {
      await runForUser(d, profile, totals);
    } catch (err) {
      console.warn(`pipeline failed for user ${profile.userId}:`, (err as Error).message);
    }
  }
  return totals;
}

async function runForUser(d: PipelineDeps, profile: ActiveProfile, totals: { matches: number; contacts: number }) {
  const candidates = (await d.store.unscoredPostings(profile.userId)).filter((p) => passesFilters(p, profile.criteria)).slice(0, (d.limits ?? limitsFromEnv({})).scored);

  const good: { matchId: number; posting: StoredPosting; score: number }[] = [];
  // Score a few postings at a time so a run fits inside the hosting time limit.
  for (let i = 0; i < candidates.length; i += SCORE_CONCURRENCY) {
    await Promise.all(candidates.slice(i, i + SCORE_CONCURRENCY).map(async (p) => {
      const { score, reasons } = await d.score(profile.resume, p, profile.criteria);
      const matchId = await d.store.saveMatch(profile.userId, p.id, score, reasons);
      if (score >= MATCH_THRESHOLD) good.push({ matchId, posting: p, score });
    }));
  }
  good.sort((a, b) => b.score - a.score);

  for (const m of good.slice(0, (d.limits ?? limitsFromEnv({})).drafted)) {
    try {
      await prepareMatch(d, profile, m);
      totals.matches++;
    } catch (err) {
      console.warn(`could not prepare match ${m.matchId}:`, (err as Error).message);
    }
  }
}

async function prepareMatch(d: PipelineDeps, profile: ActiveProfile, m: { matchId: number; posting: StoredPosting }) {
  const company = await d.store.getCompany(m.posting.companyId);
  if (company.about == null && d.fetchAbout) {
    company.about = await d.fetchAbout(company.domain);
    await d.store.setCompanyAbout(company.id, company.about);
  }

  const [tailored, coverLetter] = await Promise.all([
    d.tailor(profile.resume, m.posting),
    d.coverLetter(profile.resume, m.posting, company.name),
  ]);
  await d.store.saveMaterials(profile.userId, m.matchId, { coverLetter, tailoredText: tailored.text, pdf: tailored.pdf });

  if (!d.contactDeps) return;
  const contacts: Contact[] = await getContacts(company, m.posting.title, { cache: d.store.contactCache, ...d.contactDeps });
  const now = d.now();
  for (const [i, c] of contacts.slice(0, 3).entries()) {
    if (!c.id) continue;
    const draft = await d.draft({ user: { fullName: profile.fullName, resume: tailored.text }, contact: c, posting: m.posting, company });
    await d.store.saveDraft(profile.userId, m.matchId, c.id, draft);
    if (!c.email) continue;
    await d.store.queueFirstEmail({
      userId: profile.userId,
      contactId: c.id,
      matchId: m.matchId,
      subject: draft.subject,
      body: draft.email,
      notBefore: new Date(now.getTime() + i * CONTACT_STAGGER_DAYS * DAY),
    });
  }
}

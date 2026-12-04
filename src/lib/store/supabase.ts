import type { SupabaseClient } from "@supabase/supabase-js";
import type { Company, Contact, Posting } from "@/lib/types";
import type { PipelineStore, StoredPosting } from "@/lib/pipeline";
import { CONTACT_CACHE_DAYS } from "@/lib/contacts/lookup";
import seed from "@/lib/jobs/companies.json";

const DAY = 86_400_000;
const RECENT_DAYS = 14;

// No generated database types yet, so rows are loosely typed here and mapped explicitly below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

export function must(r: { data: unknown; error: { message: string } | null }): Row {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

const PAGE = 1000;

/** Case-insensitive exact match pattern for ilike (escapes the % and _ wildcards). */
export const likeExact = (s: string) => s.replace(/[\\%_]/g, (ch) => `\\${ch}`);

/**
 * Supabase returns at most 1,000 rows per request, silently. This pages through a query
 * (which must have a stable order) until every row is read.
 */
export async function fetchAll(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = must(await page(from, from + PAGE - 1)) as Row[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

const toPosting = (r: Record<string, unknown>): StoredPosting => ({
  id: r.id as number,
  companyId: r.company_id as number,
  externalId: r.external_id as string,
  title: r.title as string,
  location: (r.location as string) ?? null,
  remote: r.remote as boolean,
  salaryMin: (r.salary_min as number) ?? null,
  salaryMax: (r.salary_max as number) ?? null,
  description: (r.description as string) ?? "",
  applyUrl: r.apply_url as string,
  postedAt: (r.posted_at as string) ?? null,
});

export const toContact = (r: Record<string, unknown>): Contact => ({
  id: r.id as number,
  companyId: r.company_id as number,
  fullName: r.full_name as string,
  title: (r.title as string) ?? null,
  email: (r.email as string) ?? null,
  emailStatus: (r.email_status as Contact["emailStatus"]) ?? null,
  phone: (r.phone as string) ?? null,
  linkedinUrl: (r.linkedin_url as string) ?? null,
  location: (r.location as string) ?? null,
  source: r.source as Contact["source"],
  rank: r.rank as number,
});

export function supabasePipelineStore(db: SupabaseClient): PipelineStore {
  return {
    async listCompanies() {
      // Make sure every seed company exists, then return all companies with a job board.
      await db.from("companies").upsert(
        (seed as Company[]).map((c) => ({ name: c.name, domain: c.domain, ats: c.ats, board_token: c.boardToken })),
        { onConflict: "domain", ignoreDuplicates: true },
      );
      const rows = must(await db.from("companies").select("id,name,domain,ats,board_token").not("board_token", "is", null));
      return rows.map((r: Row) => ({ id: r.id, name: r.name, domain: r.domain, ats: r.ats, boardToken: r.board_token }));
    },

    postingStore: {
      async upsert(company: Company, postings: Posting[]) {
        if (!postings.length) return { inserted: 0, updated: 0 };
        const existing = await fetchAll((a, b) => db.from("postings").select("external_id").eq("company_id", company.id!).order("id").range(a, b));
        const known = new Set(existing.map((r: Row) => r.external_id));
        must(
          await db.from("postings").upsert(
            postings.map((p) => ({
              company_id: company.id, external_id: p.externalId, title: p.title, location: p.location, remote: p.remote,
              salary_min: p.salaryMin, salary_max: p.salaryMax, description: p.description, apply_url: p.applyUrl, posted_at: p.postedAt,
            })),
            { onConflict: "company_id,external_id" },
          ),
        );
        const inserted = postings.filter((p) => !known.has(p.externalId)).length;
        return { inserted, updated: postings.length - inserted };
      },
    },

    async listActiveProfiles() {
      const rows = must(await db.from("profiles").select("user_id,full_name,resume_text,criteria").not("resume_text", "is", null));
      return rows
        .filter((r: Row) => Array.isArray(r.criteria?.titles) && r.criteria.titles.length)
        .map((r: Row) => ({ userId: r.user_id, fullName: r.full_name ?? "", resume: r.resume_text, criteria: r.criteria }));
    },

    async unscoredPostings(userId) {
      const since = new Date(Date.now() - RECENT_DAYS * DAY).toISOString();
      const scored = await fetchAll((a, b) => db.from("matches").select("posting_id").eq("user_id", userId).gte("created_at", since).order("id").range(a, b));
      const seen = new Set(scored.map((r: Row) => r.posting_id));
      const rows = await fetchAll((a, b) => db.from("postings").select("*").gte("first_seen_at", since).order("id", { ascending: false }).range(a, b));
      return rows.filter((r: Row) => !seen.has(r.id)).map(toPosting);
    },

    async saveMatch(userId, postingId, score, reasons) {
      const row = must(await db.from("matches").upsert({ user_id: userId, posting_id: postingId, score, reasons }, { onConflict: "user_id,posting_id" }).select("id").single());
      return row.id;
    },

    async getCompany(id) {
      const r = must(await db.from("companies").select("*").eq("id", id).single());
      const fresh = r.about_fetched_at && Date.now() - new Date(r.about_fetched_at).getTime() < CONTACT_CACHE_DAYS * DAY;
      return { id: r.id, name: r.name, domain: r.domain, about: fresh ? r.about ?? "" : null };
    },

    async setCompanyAbout(id, about) {
      must(await db.from("companies").update({ about, about_fetched_at: new Date().toISOString() }).eq("id", id));
    },

    contactCache: {
      async get(companyId, department) {
        const since = new Date(Date.now() - CONTACT_CACHE_DAYS * DAY).toISOString();
        const lookup = must(
          await db.from("contact_lookups").select("contact_ids").eq("company_id", companyId).eq("department", department ?? "").gte("fetched_at", since).maybeSingle(),
        );
        if (!lookup) return null;
        if (!lookup.contact_ids.length) return [];
        const rows = must(await db.from("contacts").select("*").in("id", lookup.contact_ids).order("rank"));
        return rows.map(toContact);
      },
      async put(companyId, department, contacts) {
        // One row per real person per company: reuse the existing row when the email is already known,
        // so duplicate checks (unique user+contact+step) hold across departments and cache refreshes.
        const saved: Contact[] = [];
        for (const [i, c] of contacts.entries()) {
          const values = {
            company_id: companyId, department, full_name: c.fullName, title: c.title, email: c.email?.toLowerCase() ?? null, email_status: c.emailStatus,
            phone: c.phone, linkedin_url: c.linkedinUrl ?? null, location: c.location, source: c.source, rank: c.rank ?? i + 1, fetched_at: new Date().toISOString(),
          };
          let row: Row = null;
          if (c.email) {
            row = must(await db.from("contacts").select("*").eq("company_id", companyId).ilike("email", likeExact(c.email)).maybeSingle());
            if (row) row = must(await db.from("contacts").update({ title: c.title, email_status: c.emailStatus, phone: c.phone ?? row.phone, linkedin_url: c.linkedinUrl ?? row.linkedin_url, fetched_at: values.fetched_at }).eq("id", row.id).select("*").single());
          }
          if (!row) {
            const ins = await db.from("contacts").insert(values).select("*").single();
            row = ins.error?.code === "23505" && c.email
              ? must(await db.from("contacts").select("*").eq("company_id", companyId).ilike("email", likeExact(c.email)).single())
              : must(ins);
          }
          saved.push(toContact(row));
        }
        must(await db.from("contact_lookups").upsert(
          { company_id: companyId, department: department ?? "", contact_ids: saved.map((c) => c.id), fetched_at: new Date().toISOString() },
          { onConflict: "company_id,department" },
        ));
        return saved;
      },
    },

    async saveMaterials(userId, matchId, m) {
      const path = `${userId}/${matchId}.pdf`;
      const up = await db.storage.from("resumes").upload(path, m.pdf, { contentType: "application/pdf", upsert: true });
      if (up.error) throw new Error(up.error.message);
      must(await db.from("matches").update({ cover_letter: m.coverLetter, tailored_resume_text: m.tailoredText, tailored_resume_path: path }).eq("id", matchId));
    },

    async saveDraft(userId, matchId, contactId, d) {
      must(
        await db.from("outreach_drafts").upsert(
          { user_id: userId, match_id: matchId, contact_id: contactId, subject: d.subject, email: d.email, followups: d.followups, text_message: d.text },
          { onConflict: "match_id,contact_id" },
        ),
      );
    },

    async queueFirstEmail(q) {
      must(
        await db.from("messages").upsert(
          { user_id: q.userId, contact_id: q.contactId, match_id: q.matchId, step: 1, channel: "email", subject: q.subject, body: q.body, status: "queued", not_before: q.notBefore.toISOString() },
          { onConflict: "user_id,contact_id,step", ignoreDuplicates: true },
        ),
      );
    },
  };
}

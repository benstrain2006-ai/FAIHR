import { createHash, randomBytes } from "node:crypto";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function newExtensionToken(): { token: string; hash: string } {
  const token = `fhr_${randomBytes(32).toString("hex")}`;
  return { token, hash: hashToken(token) };
}

export function bearerToken(req: Request): string | null {
  const m = req.headers.get("authorization")?.match(/^Bearer (\S+)$/);
  return m ? m[1] : null;
}

export interface DraftRow {
  matchId: number;
  contactId: number;
  text: string;
  fullName: string;
  title: string | null;
  linkedinUrl: string | null;
  email: string | null;
  companyId: number;
  company: string;
  role: string;
  score: number;
}

const PROFILE = /^https:\/\/(www\.)?linkedin\.com\/in\/[\w%-]+\/?$/i;

/** LinkedIn messages to show in the extension: one per person, best match first, nobody who opted out or whose company replied. */
export function pickLinkedInDrafts(rows: DraftRow[], ctx: { doNotContact: string[]; repliedCompanies: number[] }, limit: number): DraftRow[] {
  const dnc = new Set(ctx.doNotContact.map((e) => e.toLowerCase()));
  const replied = new Set(ctx.repliedCompanies);
  const seen = new Set<number>();
  return rows
    .filter((r) => r.linkedinUrl && PROFILE.test(r.linkedinUrl))
    .filter((r) => !(r.email && dnc.has(r.email.toLowerCase())) && !replied.has(r.companyId))
    .sort((a, b) => b.score - a.score)
    .filter((r) => (seen.has(r.contactId) ? false : (seen.add(r.contactId), true)))
    .slice(0, limit);
}

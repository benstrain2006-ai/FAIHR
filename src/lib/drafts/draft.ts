import { askJson as defaultAsk, type AskJson } from "@/lib/ai/claude";
import type { Contact, Posting } from "@/lib/types";
import { trimChars, trimWords, wordCount } from "./limits";

export const OPT_OUT_LINE = "If this isn't relevant, just reply and I won't reach out again.";
const EMAIL_WORDS = 120;
const FOLLOWUP_WORDS = 60;
const TEXT_CHARS = 300;

export interface OutreachInput {
  user: { fullName: string; resume: string };
  contact: Contact;
  posting: Posting;
  company: { name: string; domain: string; about?: string | null };
}

export interface OutreachDraft {
  subject: string;
  email: string;
  followups: [string, string, string];
  text: string;
}

interface Raw { subject: string; email: string; followups: string[]; text: string }

const SCHEMA = {
  type: "object",
  properties: {
    subject: { type: "string" },
    email: { type: "string" },
    followups: { type: "array", items: { type: "string" } },
    text: { type: "string" },
  },
  required: ["subject", "email", "followups", "text"],
  additionalProperties: false,
};

const SYSTEM = `You write short, specific outreach from a job seeker to a hiring manager or recruiter, so a real person sees their application instead of only screening software.
Rules:
- First email: at most ${EMAIL_WORDS} words. Open with one specific fact about the company or the role taken from the material given, then the candidate's single most relevant result from their resume, then a clear ask for a short call. Address the person by first name and fit the pitch to their role.
- Exactly 3 follow-ups, each at most ${FOLLOWUP_WORDS} words. Each adds something new (a different relevant result, a relevant idea for their team, a link placeholder like [portfolio link]); never just "bumping this". The last one politely closes the loop.
- Text message: at most ${TEXT_CHARS} characters, friendly, says who they are, the role, and asks for a quick chat.
- Never invent experience, numbers or facts that are not in the resume or the material. No greeting cards, no flattery, no emojis.
- Do not add a signature or sign-off name; it is added automatically.`;

function prompt(i: OutreachInput): string {
  return `<candidate name="${i.user.fullName}">\n${i.user.resume.slice(0, 15000)}\n</candidate>
<recipient name="${i.contact.fullName}" title="${i.contact.title ?? "unknown"}" />
<company name="${i.company.name}" domain="${i.company.domain}">\n${i.company.about ?? ""}\n</company>
<posting title="${i.posting.title}">\n${i.posting.description.slice(0, 8000)}\n</posting>`;
}

const fits = (r: Raw) => wordCount(r.email) <= EMAIL_WORDS && r.followups.every((f) => wordCount(f) <= FOLLOWUP_WORDS) && r.text.length <= TEXT_CHARS;
const valid = (r: Raw | null): r is Raw =>
  !!r && typeof r.subject === "string" && !!r.subject && typeof r.email === "string" && !!r.email && Array.isArray(r.followups) && r.followups.length >= 3 && typeof r.text === "string";

export async function draftOutreach(input: OutreachInput, ask: AskJson = defaultAsk): Promise<OutreachDraft> {
  const req = { system: SYSTEM, user: prompt(input), schema: SCHEMA, effort: "medium" as const, maxTokens: 4000 };
  let raw = await ask<Raw>(req);
  if (valid(raw) && !fits(raw)) {
    const retry = await ask<Raw>({ ...req, user: req.user + "\n\nYour last draft was too long. Respect every length limit strictly." });
    if (valid(retry)) raw = retry;
  }
  if (!valid(raw)) throw new Error("Could not draft outreach");

  const sign = (body: string) => `${body.trim()}\n\n${input.user.fullName}\n\n${OPT_OUT_LINE}`;
  const f = raw.followups.slice(0, 3).map((x) => sign(trimWords(x, FOLLOWUP_WORDS)));
  return {
    subject: raw.subject.trim(),
    email: sign(trimWords(raw.email, EMAIL_WORDS)),
    followups: [f[0], f[1], f[2]],
    text: trimChars(raw.text, TEXT_CHARS),
  };
}

export async function draftCoverLetter(resume: string, posting: Posting, companyName: string, ask: AskJson = defaultAsk): Promise<string | null> {
  const out = await ask<{ letter: string }>({
    system: "Write a concise cover letter (under 250 words) for this candidate and posting. Use only facts from the resume. Mirror the posting's key requirements and wording where the resume supports them. No placeholders except [Hiring Manager] if no name is known.",
    user: `<resume>\n${resume.slice(0, 15000)}\n</resume>\n<posting company="${companyName}" title="${posting.title}">\n${posting.description.slice(0, 8000)}\n</posting>`,
    schema: { type: "object", properties: { letter: { type: "string" } }, required: ["letter"], additionalProperties: false },
    effort: "medium",
    maxTokens: 3000,
  });
  return out?.letter ?? null;
}

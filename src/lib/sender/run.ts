import type { EmailStatus } from "@/lib/types";
import { GmailAuthError, type OutgoingEmail } from "@/lib/gmail/send";
import { dailyCap } from "./caps";
import { inSendWindow, localDate, tzForLocation } from "./schedule";

export const FOLLOWUP_DAYS = [4, 9, 16];
export const BOUNCE_RATE_LIMIT = 0.03;
export const BOUNCE_MIN_SENT = 20;
const DAY = 86_400_000;

export interface SenderProfile {
  userId: string;
  fullName: string;
  fromEmail: string;
  timezone: string;
  autosendEnabled: boolean;
  autosendEnabledAt: Date | null;
  templateApproved: boolean;
  dailyMax: number;
  sequenceLength: number;
  pausedReason: string | null;
}

export type MessageStatus = "queued" | "sent" | "bounced" | "replied" | "skipped";

export interface OutboundMessage {
  id: number;
  contactId: number;
  contactEmail: string | null;
  contactLocation: string | null;
  emailStatus: EmailStatus | null;
  source: "pdl" | "hunter";
  companyId: number;
  matchId: number;
  score: number;
  step: number;
  status: MessageStatus;
  subject: string;
  body: string;
  threadId: string | null;
  notBefore: Date | null;
  sentAt: Date | null;
  /** Follow-up bodies drafted for this contact (steps 2-4). */
  followups: string[];
  resumePath: string | null;
}

export interface SenderStore {
  listSenders(): Promise<SenderProfile[]>;
  /** The user's outreach from the last 60 days plus their do-not-contact list. */
  loadState(userId: string): Promise<{ messages: OutboundMessage[]; doNotContact: string[] }>;
  markSent(id: number, ids: { messageId: string; threadId: string }, at: Date): Promise<void>;
  setStatus(id: number, status: MessageStatus, reason?: string): Promise<void>;
  /** Inserts a follow-up row; returns null when that step already exists (another run got there first). */
  insertFollowup(userId: string, m: Omit<OutboundMessage, "id" | "status" | "sentAt">): Promise<number | null>;
  pause(userId: string, reason: string): Promise<void>;
  addDoNotContact(userId: string, email: string): Promise<void>;
  setMatchStatus(matchId: number, status: string): Promise<void>;
  resumePdf(path: string): Promise<Buffer | null>;
}

export interface UserMailer {
  send(e: OutgoingEmail): Promise<{ messageId: string; threadId: string }>;
  checkReplies(sent: { threadId: string; contactEmail: string }[]): Promise<{ replied: string[]; optOuts: string[]; bounced: string[] }>;
}

export interface SenderDeps {
  store: SenderStore;
  gmailFor(userId: string): Promise<UserMailer | null>;
}

export async function runSender(now: Date, deps: SenderDeps) {
  const result = { sent: 0, skipped: 0, paused: [] as string[] };
  for (const p of await deps.store.listSenders()) {
    if (!p.autosendEnabled || !p.templateApproved || p.pausedReason || !p.autosendEnabledAt) continue;
    try {
      await runForUser(now, p, deps, result);
    } catch (err) {
      if (err instanceof GmailAuthError) {
        await deps.store.pause(p.userId, "gmail_disconnected");
        result.paused.push(p.userId);
      } else {
        console.warn(`sender failed for ${p.userId}:`, (err as Error).message);
      }
    }
  }
  return result;
}

const lower = (s: string | null) => (s ?? "").toLowerCase();

async function runForUser(now: Date, p: SenderProfile, deps: SenderDeps, result: { sent: number; skipped: number; paused: string[] }) {
  const { store } = deps;
  const mailer = await deps.gmailFor(p.userId);
  if (!mailer) throw new GmailAuthError();
  const { messages, doNotContact } = await store.loadState(p.userId);
  const dnc = new Set(doNotContact.map((e) => e.toLowerCase()));

  // 1. Replies, opt-outs and bounces first, so nothing goes to someone who already answered.
  const live = messages.filter((m) => m.step === 1 && m.status === "sent" && m.threadId && m.contactEmail);
  const { replied, optOuts, bounced } = await mailer.checkReplies(live.map((m) => ({ threadId: m.threadId!, contactEmail: m.contactEmail! })));
  const repliedSet = new Set(replied.map((e) => e.toLowerCase()));
  const bouncedSet = new Set(bounced.map((e) => e.toLowerCase()));
  for (const e of optOuts) {
    if (!dnc.has(e.toLowerCase())) await store.addDoNotContact(p.userId, e.toLowerCase());
    dnc.add(e.toLowerCase());
  }

  const repliedCompanies = new Set(messages.filter((m) => m.status === "replied").map((m) => m.companyId));
  for (const m of live) {
    if (repliedSet.has(lower(m.contactEmail))) {
      await store.setStatus(m.id, "replied");
      m.status = "replied";
      repliedCompanies.add(m.companyId);
      await store.setMatchStatus(m.matchId, "replied");
    } else if (bouncedSet.has(lower(m.contactEmail))) {
      await store.setStatus(m.id, "bounced");
      m.status = "bounced";
    }
  }
  for (const m of messages) {
    if (m.status === "queued" && repliedCompanies.has(m.companyId)) {
      await store.setStatus(m.id, "skipped", "company_replied");
      m.status = "skipped";
      result.skipped++;
    }
  }

  // 2. Bounce-rate safety pause.
  const weekAgo = now.getTime() - 7 * DAY;
  const recent = messages.filter((m) => m.sentAt && m.sentAt.getTime() >= weekAgo && (m.status === "sent" || m.status === "bounced" || m.status === "replied"));
  const recentBounces = recent.filter((m) => m.status === "bounced").length;
  if (recent.length >= BOUNCE_MIN_SENT && recentBounces / recent.length > BOUNCE_RATE_LIMIT) {
    await store.pause(p.userId, "high_bounce_rate");
    result.paused.push(p.userId);
    return;
  }

  const contactTz = (m: OutboundMessage) => tzForLocation(m.contactLocation) ?? p.timezone;
  const from = `${p.fullName} <${p.fromEmail}>`;

  // 3. Follow-ups (don't count toward the daily cap).
  const byContact = new Map<number, OutboundMessage[]>();
  for (const m of messages) byContact.set(m.contactId, [...(byContact.get(m.contactId) ?? []), m]);
  for (const thread of byContact.values()) {
    const first = thread.find((m) => m.step === 1);
    if (!first || first.status !== "sent" || !first.sentAt || !first.threadId || !first.contactEmail) continue;
    if (repliedCompanies.has(first.companyId) || dnc.has(lower(first.contactEmail))) continue;
    if (thread.some((m) => m.status === "replied" || m.status === "bounced")) continue;
    const lastStep = Math.max(...thread.map((m) => m.step));
    const next = lastStep + 1;
    if (next > Math.min(p.sequenceLength, 4)) continue;
    const age = (now.getTime() - first.sentAt.getTime()) / DAY;
    if (age < FOLLOWUP_DAYS[next - 2]) continue;
    if (!inSendWindow(now, contactTz(first), p.timezone)) continue;
    const body = first.followups[next - 2];
    if (!body) continue;
    const subject = first.subject.startsWith("Re: ") ? first.subject : `Re: ${first.subject}`;
    const id = await store.insertFollowup(p.userId, { ...first, step: next, subject, body, notBefore: now });
    if (id === null) continue;
    const ids = await mailer.send({ from, to: first.contactEmail, subject, body, threadId: first.threadId });
    await store.markSent(id, ids, now);
    messages.push({ ...first, id, step: next, subject, body, status: "sent", sentAt: now, threadId: ids.threadId });
  }

  // 4. New first emails, best matches first, up to today's cap.
  const today = localDate(now, p.timezone);
  let budget =
    dailyCap(p.autosendEnabledAt!, now, p.dailyMax) -
    messages.filter((m) => m.step === 1 && m.sentAt && localDate(m.sentAt, p.timezone) === today).length;
  const due = messages
    .filter((m) => m.step === 1 && m.status === "queued" && (!m.notBefore || m.notBefore <= now))
    .sort((a, b) => b.score - a.score);

  for (const m of due) {
    if (budget <= 0) break;
    const email = lower(m.contactEmail);
    const verified = m.emailStatus === "valid" || (m.emailStatus === "accept_all" && m.source === "pdl");
    const skip = !email || !verified ? "email_not_verified" : dnc.has(email) ? "do_not_contact" : null;
    if (skip) {
      await store.setStatus(m.id, "skipped", skip);
      m.status = "skipped";
      result.skipped++;
      continue;
    }
    if (!inSendWindow(now, contactTz(m), p.timezone)) continue;
    const pdf = m.resumePath ? await store.resumePdf(m.resumePath) : null;
    const ids = await mailer.send({
      from,
      to: m.contactEmail!,
      subject: m.subject,
      body: m.body,
      attachment: pdf ? { filename: `${p.fullName} - Resume.pdf`, content: pdf } : undefined,
    });
    await store.markSent(m.id, ids, now);
    m.status = "sent";
    m.sentAt = now;
    budget--;
    result.sent++;
    await store.setMatchStatus(m.matchId, "contacted");
  }
}

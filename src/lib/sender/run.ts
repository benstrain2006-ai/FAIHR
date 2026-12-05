import type { EmailStatus } from "@/lib/types";
import { GmailAuthError, GmailQuotaError, GmailRecipientError, type OutgoingEmail } from "@/lib/gmail/send";
import { dailyCap } from "./caps";
import { inSendWindow, localDate, tzForLocation } from "./schedule";

export const FOLLOWUP_DAYS = [4, 9, 16];
export const BOUNCE_RATE_LIMIT = 0.03;
export const BOUNCE_MIN_SENT = 20;
/** At most this many people per company, and at least this many days between first emails at one company. */
export const MAX_CONTACTS_PER_COMPANY = 3;
export const COMPANY_GAP_DAYS = 7;
/** Across all FAIHR users, at most this many first emails to one person per 7 days. */
export const RECIPIENT_WEEKLY_CAP = 3;
/** Spread the day's sends over the morning window instead of one burst. */
export const RUNS_PER_WINDOW = 6;
const REPLY_CHECK_DAYS = 30;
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

export type MessageStatus = "queued" | "sending" | "sent" | "bounced" | "replied" | "skipped";

/** Every first email this user has ever sent, with its outcome. Not limited to the working window. */
export interface CompanyHistoryEntry { companyId: number; email: string; sentAt: Date; status: string }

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
  /** Active outreach (queued rows and recent threads), the do-not-contact list, and all-time first-email history. */
  loadState(userId: string): Promise<{ messages: OutboundMessage[]; doNotContact: string[]; companyHistory: CompanyHistoryEntry[] }>;
  /** Atomically moves a row from queued to sending. False means another run already took it. */
  claim(id: number): Promise<boolean>;
  /** Cross-user checks for these addresses: global opt-outs and first emails received in the last 7 days. */
  recipientChecks(emails: string[]): Promise<{ optedOut: Set<string>; recentFirstSends: Map<string, number> }>;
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
  checkReplies(sent: { threadId: string; contactEmail: string }[], ownEmail: string): Promise<{ replied: string[]; optOuts: string[]; bounced: string[] }>;
}

export interface SenderDeps {
  store: SenderStore;
  gmailFor(userId: string): Promise<UserMailer | null>;
}

/** Users handled in parallel, and when to stop starting new users so the run ends inside the platform limit. */
export const SENDER_CONCURRENCY = 8;
export const SENDER_TIME_BUDGET_MS = 240_000; // stays under the 300s function limit

export async function runSender(now: Date, deps: SenderDeps & { clock?: () => number }) {
  const result = { sent: 0, skipped: 0, paused: [] as string[] };
  const clock = deps.clock ?? Date.now;
  const startedAt = clock();
  // Shuffle so the same users aren't always last in line when a run runs out of time.
  const queue = (await deps.store.listSenders())
    .filter((p) => p.autosendEnabled && p.templateApproved && !p.pausedReason && p.autosendEnabledAt)
    .sort(() => Math.random() - 0.5);
  const worker = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      if (clock() - startedAt > SENDER_TIME_BUDGET_MS) return;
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
  };
  await Promise.all(Array.from({ length: SENDER_CONCURRENCY }, worker));
  return result;
}

const lower = (s: string | null) => (s ?? "").toLowerCase();

async function runForUser(now: Date, p: SenderProfile, deps: SenderDeps, result: { sent: number; skipped: number; paused: string[] }) {
  const { store } = deps;
  const mailer = await deps.gmailFor(p.userId);
  if (!mailer) throw new GmailAuthError();
  const { messages, doNotContact, companyHistory } = await store.loadState(p.userId);
  const dnc = new Set(doNotContact.map((e) => e.toLowerCase()));

  const skip = async (m: OutboundMessage, reason: string) => {
    await store.setStatus(m.id, "skipped", reason);
    m.status = "skipped";
    result.skipped++;
  };

  // 1. Replies, opt-outs and bounces first, so nothing goes to someone who already answered.
  const checkSince = now.getTime() - REPLY_CHECK_DAYS * DAY;
  const live = messages.filter((m) => m.step === 1 && m.status === "sent" && m.threadId && m.contactEmail && m.sentAt && m.sentAt.getTime() >= checkSince);
  const { replied, optOuts, bounced } = await mailer.checkReplies(
    live.map((m) => ({ threadId: m.threadId!, contactEmail: m.contactEmail! })),
    p.fromEmail,
  );
  const repliedSet = new Set(replied.map((e) => e.toLowerCase()));
  const bouncedSet = new Set(bounced.map((e) => e.toLowerCase()));
  for (const e of optOuts) {
    if (!dnc.has(e.toLowerCase())) await store.addDoNotContact(p.userId, e.toLowerCase());
    dnc.add(e.toLowerCase());
  }

  const repliedCompanies = new Set(companyHistory.filter((h) => h.status === "replied").map((h) => h.companyId));
  for (const m of messages) if (m.status === "replied") repliedCompanies.add(m.companyId);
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
    if (m.status === "queued" && repliedCompanies.has(m.companyId)) await skip(m, "company_replied");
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

  /** Sends one email. Returns false when the user's run should stop for now (Gmail limit). */
  const deliver = async (m: OutboundMessage, email: OutgoingEmail): Promise<"sent" | "failed" | "stop"> => {
    try {
      const ids = await mailer.send(email);
      await store.markSent(m.id, ids, now);
      m.status = "sent";
      m.sentAt = now;
      m.threadId = ids.threadId;
      return "sent";
    } catch (err) {
      if (err instanceof GmailAuthError) throw err;
      if (err instanceof GmailQuotaError) {
        await store.setStatus(m.id, "queued");
        m.status = "queued";
        return "stop";
      }
      if (err instanceof GmailRecipientError) {
        await skip(m, "send_failed");
        return "failed";
      }
      console.warn(`send failed for message ${m.id}:`, (err as Error).message);
      await store.setStatus(m.id, "queued");
      m.status = "queued";
      return "failed";
    }
  };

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
    const row: OutboundMessage = { ...first, id, step: next, subject, body, status: "sending", sentAt: null };
    messages.push(row);
    const outcome = await deliver(row, { from, to: first.contactEmail, subject, body, threadId: first.threadId });
    if (outcome === "stop") return;
  }

  // 4. New first emails, best matches first, up to today's cap, spread over several runs.
  const today = localDate(now, p.timezone);
  const cap = dailyCap(p.autosendEnabledAt!, now, p.dailyMax);
  let budget = Math.min(
    cap - messages.filter((m) => m.step === 1 && m.sentAt && localDate(m.sentAt, p.timezone) === today).length,
    Math.ceil(cap / RUNS_PER_WINDOW),
  );
  const due = messages
    .filter((m) => m.step === 1 && m.status === "queued" && (!m.notBefore || m.notBefore <= now))
    .sort((a, b) => b.score - a.score);
  if (budget <= 0 || !due.length) return;

  const history = [...companyHistory];
  for (const m of messages) {
    if (m.step === 1 && m.sentAt && m.contactEmail && !history.some((h) => h.email === lower(m.contactEmail) && h.companyId === m.companyId)) {
      history.push({ companyId: m.companyId, email: lower(m.contactEmail), sentAt: m.sentAt, status: m.status });
    }
  }
  const everEmailed = new Set(history.map((h) => h.email.toLowerCase()));
  const checks = await store.recipientChecks([...new Set(due.map((m) => lower(m.contactEmail)).filter(Boolean))]);

  for (const m of due) {
    if (budget <= 0) break;
    const email = lower(m.contactEmail);
    const verified = m.emailStatus === "valid" || (m.emailStatus === "accept_all" && m.source === "pdl");
    if (!email || !verified) { await skip(m, "email_not_verified"); continue; }
    if (dnc.has(email) || checks.optedOut.has(email)) { await skip(m, "do_not_contact"); continue; }
    if (everEmailed.has(email)) { await skip(m, "already_contacted"); continue; }
    if (repliedCompanies.has(m.companyId)) { await skip(m, "company_replied"); continue; }

    const atCompany = history.filter((h) => h.companyId === m.companyId);
    if (new Set(atCompany.map((h) => h.email.toLowerCase())).size >= MAX_CONTACTS_PER_COMPANY) { await skip(m, "company_limit"); continue; }
    const lastAtCompany = Math.max(0, ...atCompany.map((h) => h.sentAt.getTime()));
    if (now.getTime() - lastAtCompany < COMPANY_GAP_DAYS * DAY) continue;
    if ((checks.recentFirstSends.get(email) ?? 0) >= RECIPIENT_WEEKLY_CAP) continue;
    if (!inSendWindow(now, contactTz(m), p.timezone)) continue;

    if (!(await store.claim(m.id))) continue;
    m.status = "sending";
    const pdf = m.resumePath ? await store.resumePdf(m.resumePath) : null;
    const outcome = await deliver(m, {
      from,
      to: m.contactEmail!,
      subject: m.subject,
      body: m.body,
      attachment: pdf ? { filename: `${p.fullName} - Resume.pdf`, content: pdf } : undefined,
    });
    if (outcome === "stop") return;
    if (outcome !== "sent") continue;
    budget--;
    result.sent++;
    history.push({ companyId: m.companyId, email, sentAt: now, status: "sent" });
    everEmailed.add(email);
    await store.setMatchStatus(m.matchId, "contacted");
  }
}

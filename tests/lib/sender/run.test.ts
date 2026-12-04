import { describe, it, expect, vi, beforeEach } from "vitest";
import { runSender, FOLLOWUP_DAYS, type SenderStore, type SenderProfile, type OutboundMessage } from "@/lib/sender/run";
import { GmailAuthError } from "@/lib/gmail/send";

// 14:30 UTC = 09:30 in New York: inside the send window.
const NOW = new Date("2026-12-07T14:30:00Z");
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY);

function profile(o: Partial<SenderProfile> = {}): SenderProfile {
  return { userId: "u1", fullName: "Ben Strain", fromEmail: "ben@gmail.com", timezone: "America/New_York", autosendEnabled: true, autosendEnabledAt: daysAgo(30), templateApproved: true, dailyMax: 50, sequenceLength: 4, pausedReason: null, ...o };
}

let seq = 1;
function msg(o: Partial<OutboundMessage> = {}): OutboundMessage {
  const id = seq++;
  return {
    id, contactId: id, contactEmail: `c${id}@acme.com`, contactLocation: "New York, NY", emailStatus: "valid", source: "pdl",
    companyId: 1, matchId: 1, score: 80, step: 1, status: "queued", subject: "Product Designer", body: "Hi", threadId: null,
    notBefore: daysAgo(0), sentAt: null, followups: ["f1", "f2", "f3"], resumePath: null, ...o,
  };
}

function fakeStore(p: SenderProfile, messages: OutboundMessage[], dnc: string[] = []) {
  const writes = { sent: [] as number[], skipped: [] as [number, string][], inserted: [] as OutboundMessage[], paused: [] as string[], dnc: [] as string[], statuses: [] as [number, string][], matchStatus: [] as [number, string][] };
  const store: SenderStore = {
    listSenders: async () => [p],
    loadState: async () => ({ messages, doNotContact: dnc }),
    markSent: async (id, ids, at) => { const m = messages.find((x) => x.id === id)!; m.status = "sent"; m.threadId = ids.threadId; m.sentAt = at; writes.sent.push(id); },
    setStatus: async (id, status, reason) => { const m = messages.find((x) => x.id === id)!; m.status = status; if (status === "skipped") writes.skipped.push([id, reason ?? ""]); else writes.statuses.push([id, status]); },
    insertFollowup: async (_u, m) => {
      if (messages.some((x) => x.contactId === m.contactId && x.step === m.step)) return null;
      const row = { ...m, id: seq++, status: "queued" as const, sentAt: null };
      messages.push(row);
      writes.inserted.push(row);
      return row.id;
    },
    pause: async (_u, reason) => { writes.paused.push(reason); },
    addDoNotContact: async (_u, email) => { writes.dnc.push(email); },
    setMatchStatus: async (id, s) => { writes.matchStatus.push([id, s]); },
    resumePdf: async () => null,
  };
  return { store, writes };
}

function gmail(replies: { replied?: string[]; optOuts?: string[]; bounced?: string[] } = {}) {
  let n = 0;
  return {
    send: vi.fn(async (_e: unknown) => { n++; return { messageId: `g${n}`, threadId: `t${n}` }; }),
    checkReplies: vi.fn(async () => ({ replied: replies.replied ?? [], optOuts: replies.optOuts ?? [], bounced: replies.bounced ?? [] })),
  };
}

beforeEach(() => { seq = 1; });

describe("runSender", () => {
  it("does nothing for users who haven't turned on auto-send, approved the template, or are paused", async () => {
    for (const p of [profile({ autosendEnabled: false }), profile({ templateApproved: false }), profile({ pausedReason: "user_paused" })]) {
      const { store } = fakeStore(p, [msg()]);
      const g = gmail();
      await runSender(NOW, { store, gmailFor: async () => g });
      expect(g.send).not.toHaveBeenCalled();
    }
  });

  it("sends at most today's cap of first emails, best matches first", async () => {
    const p = profile({ autosendEnabledAt: daysAgo(0) }); // day 0 -> cap 15
    const messages = Array.from({ length: 20 }, (_, i) => msg({ score: 60 + i, companyId: i + 1 }));
    const { store, writes } = fakeStore(p, messages);
    const g = gmail();
    const out = await runSender(NOW, { store, gmailFor: async () => g });
    expect(out.sent).toBe(15);
    const sentScores = writes.sent.map((id) => messages.find((m) => m.id === id)!.score);
    expect(Math.min(...sentScores)).toBe(65);
  });

  it("counts first emails already sent today against the cap", async () => {
    const p = profile({ autosendEnabledAt: daysAgo(0) });
    const already = Array.from({ length: 14 }, (_, i) => msg({ status: "sent", sentAt: new Date(NOW.getTime() - 3600_000), threadId: `old${i}`, companyId: 100 + i }));
    const { store } = fakeStore(p, [...already, msg({ companyId: 1 }), msg({ companyId: 2 })]);
    const out = await runSender(NOW, { store, gmailFor: async () => gmail() });
    expect(out.sent).toBe(1);
  });

  it("sends nothing new when run twice in the same window", async () => {
    const { store } = fakeStore(profile(), [msg(), msg({ companyId: 2 })]);
    const g = gmail();
    const first = await runSender(NOW, { store, gmailFor: async () => g });
    const second = await runSender(new Date(NOW.getTime() + 600_000), { store, gmailFor: async () => g });
    expect(first.sent).toBe(2);
    expect(second.sent).toBe(0);
  });

  it("never sends to unverified addresses or people on the do-not-contact list", async () => {
    const a = msg({ emailStatus: "unknown" });
    const b = msg({ emailStatus: "invalid", companyId: 2 });
    const c = msg({ emailStatus: "accept_all", source: "hunter", companyId: 3 });
    const d = msg({ contactEmail: "nope@acme.com", companyId: 4 });
    const { store, writes } = fakeStore(profile(), [a, b, c, d], ["nope@acme.com"]);
    const g = gmail();
    await runSender(NOW, { store, gmailFor: async () => g });
    expect(g.send).not.toHaveBeenCalled();
    expect(writes.skipped.map(([, r]) => r).sort()).toEqual(["do_not_contact", "email_not_verified", "email_not_verified", "email_not_verified"]);
  });

  it("allows accept_all addresses that came from People Data Labs", async () => {
    const { store } = fakeStore(profile(), [msg({ emailStatus: "accept_all", source: "pdl" })]);
    expect((await runSender(NOW, { store, gmailFor: async () => gmail() })).sent).toBe(1);
  });

  it("waits for the contact's own morning", async () => {
    const { store } = fakeStore(profile(), [msg({ contactLocation: "San Francisco, CA" })]); // 06:30 there
    expect((await runSender(NOW, { store, gmailFor: async () => gmail() })).sent).toBe(0);
  });

  it("waits until a later contact's start date", async () => {
    const { store } = fakeStore(profile(), [msg({ notBefore: new Date(NOW.getTime() + 7 * DAY) })]);
    expect((await runSender(NOW, { store, gmailFor: async () => gmail() })).sent).toBe(0);
  });

  it("sends follow-ups on days 4, 9 and 16 in the same thread, and never a 5th email", async () => {
    const first = msg({ status: "sent", sentAt: daysAgo(4), threadId: "t-first", subject: "Product Designer" });
    const { store, writes } = fakeStore(profile(), [first]);
    const g = gmail();
    await runSender(NOW, { store, gmailFor: async () => g });
    expect(writes.inserted.map((m) => m.step)).toEqual([2]);
    expect(g.send.mock.calls[0][0]).toMatchObject({ threadId: "t-first", subject: "Re: Product Designer", body: "f1" });

    for (const [day, step] of [[9, 3], [16, 4]] as const) {
      first.sentAt = daysAgo(day);
      await runSender(NOW, { store, gmailFor: async () => g });
      expect(writes.inserted.at(-1)!.step).toBe(step);
    }
    first.sentAt = daysAgo(40);
    await runSender(NOW, { store, gmailFor: async () => g });
    expect(writes.inserted).toHaveLength(3);
    expect(FOLLOWUP_DAYS).toEqual([4, 9, 16]);
  });

  it("respects a shorter sequence length", async () => {
    const first = msg({ status: "sent", sentAt: daysAgo(10), threadId: "t" });
    const { store, writes } = fakeStore(profile({ sequenceLength: 1 }), [first]);
    await runSender(NOW, { store, gmailFor: async () => gmail() });
    expect(writes.inserted).toHaveLength(0);
  });

  it("follow-ups don't count toward the cap", async () => {
    const p = profile({ autosendEnabledAt: daysAgo(0) });
    const sentToday = Array.from({ length: 15 }, (_, i) => msg({ status: "sent", sentAt: new Date(NOW.getTime() - 60_000), threadId: `x${i}`, companyId: 50 + i }));
    const old = msg({ status: "sent", sentAt: daysAgo(4), threadId: "t-old", companyId: 99 });
    const { store, writes } = fakeStore(p, [...sentToday, old]);
    await runSender(NOW, { store, gmailFor: async () => gmail() });
    expect(writes.inserted).toHaveLength(1);
  });

  it("a reply from anyone at a company stops all mail to that company and marks the match replied", async () => {
    const first = msg({ status: "sent", sentAt: daysAgo(4), threadId: "t1", contactEmail: "maya@acme.com", companyId: 7, matchId: 3 });
    const second = msg({ contactEmail: "sam@acme.com", companyId: 7, matchId: 3 });
    const { store, writes } = fakeStore(profile(), [first, second]);
    const g = gmail({ replied: ["maya@acme.com"] });
    await runSender(NOW, { store, gmailFor: async () => g });
    expect(g.send).not.toHaveBeenCalled();
    expect(writes.statuses).toContainEqual([first.id, "replied"]);
    expect(writes.skipped).toContainEqual([second.id, "company_replied"]);
    expect(writes.matchStatus).toContainEqual([3, "replied"]);
  });

  it("adds opt-outs to the do-not-contact list", async () => {
    const first = msg({ status: "sent", sentAt: daysAgo(4), threadId: "t1", contactEmail: "sam@globex.com" });
    const { store, writes } = fakeStore(profile(), [first]);
    await runSender(NOW, { store, gmailFor: async () => gmail({ replied: ["sam@globex.com"], optOuts: ["sam@globex.com"] }) });
    expect(writes.dnc).toEqual(["sam@globex.com"]);
  });

  it("pauses a user whose bounce rate passes 3%", async () => {
    const sent = Array.from({ length: 30 }, (_, i) => msg({ status: "sent", sentAt: daysAgo(2), threadId: `t${i}`, contactEmail: `p${i}@x.com`, companyId: 200 + i }));
    const { store, writes } = fakeStore(profile(), [...sent, msg({ companyId: 1 })]);
    const g = gmail({ bounced: ["p0@x.com"] }); // 1/30 = 3.3%
    await runSender(NOW, { store, gmailFor: async () => g });
    expect(writes.paused).toEqual(["high_bounce_rate"]);
    expect(g.send).not.toHaveBeenCalled();
  });

  it("pauses the user when Gmail access is revoked", async () => {
    const { store, writes } = fakeStore(profile(), [msg()]);
    const g = gmail();
    g.send.mockRejectedValue(new GmailAuthError());
    await runSender(NOW, { store, gmailFor: async () => g });
    expect(writes.paused).toEqual(["gmail_disconnected"]);
  });

  it("pauses when Gmail isn't connected at all", async () => {
    const { store, writes } = fakeStore(profile(), [msg()]);
    await runSender(NOW, { store, gmailFor: async () => null });
    expect(writes.paused).toEqual(["gmail_disconnected"]);
  });
});

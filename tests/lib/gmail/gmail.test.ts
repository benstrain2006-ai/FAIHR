import { describe, it, expect, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { encrypt, decrypt } from "@/lib/crypto";
import { buildMime, sendEmail, GmailAuthError, GmailQuotaError, GmailRecipientError, type GmailApi } from "@/lib/gmail/send";
import { checkReplies } from "@/lib/gmail/replies";

const key = randomBytes(32).toString("base64");

describe("crypto", () => {
  it("round-trips and produces different ciphertext each time", () => {
    const a = encrypt("refresh-token", key);
    expect(decrypt(a, key)).toBe("refresh-token");
    expect(encrypt("refresh-token", key)).not.toBe(a);
  });
  it("fails on tampering", () => {
    const a = encrypt("refresh-token", key);
    const bad = a.slice(0, -4) + (a.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect(() => decrypt(bad, key)).toThrow();
  });
});

describe("buildMime", () => {
  it("builds a plain email", () => {
    const raw = Buffer.from(buildMime({ from: "Ben <ben@x.com>", to: "maya@acme.com", subject: "Hi", body: "Hello" }), "base64url").toString();
    expect(raw).toContain("To: maya@acme.com");
    expect(raw).toContain("Subject: Hi");
    expect(raw).toContain(Buffer.from("Hello").toString("base64"));
  });
  it("attaches a PDF", () => {
    const raw = Buffer.from(buildMime({ from: "b@x.com", to: "m@a.com", subject: "S", body: "B", attachment: { filename: "Ben Strain - Resume.pdf", content: Buffer.from("%PDF-1.7") } }), "base64url").toString();
    expect(raw).toContain("multipart/mixed");
    expect(raw).toContain('filename="Ben Strain - Resume.pdf"');
    expect(raw).toContain(Buffer.from("%PDF-1.7").toString("base64"));
  });
  it("encodes non-ASCII subjects", () => {
    const raw = Buffer.from(buildMime({ from: "b@x.com", to: "m@a.com", subject: "Café role", body: "B" }), "base64url").toString();
    expect(raw).toContain("Subject: =?UTF-8?B?");
  });
});

describe("sendEmail", () => {
  it("sends in the given thread and returns ids", async () => {
    const api: GmailApi = { send: vi.fn().mockResolvedValue({ id: "m1", threadId: "t1" }), getThread: vi.fn(), search: vi.fn() };
    const out = await sendEmail(api, { from: "b@x.com", to: "m@a.com", subject: "Re: S", body: "B", threadId: "t1" });
    expect(out).toEqual({ messageId: "m1", threadId: "t1" });
    expect((api.send as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBe("t1");
  });
  it("turns a revoked Google grant into GmailAuthError", async () => {
    const err = Object.assign(new Error("invalid_grant"), { response: { data: { error: "invalid_grant" } } });
    const api: GmailApi = { send: vi.fn().mockRejectedValue(err), getThread: vi.fn(), search: vi.fn() };
    await expect(sendEmail(api, { from: "b", to: "m", subject: "s", body: "b" })).rejects.toBeInstanceOf(GmailAuthError);
  });
});

describe("sendEmail error mapping", () => {
  const failWith = (err: unknown): GmailApi => ({ send: vi.fn().mockRejectedValue(err), getThread: vi.fn(), search: vi.fn() });
  const e = { from: "b", to: "m", subject: "s", body: "b" };
  it("treats a missing permission (403 insufficient scopes) as needing a reconnect", async () => {
    await expect(sendEmail(failWith(Object.assign(new Error("Request had insufficient authentication scopes."), { code: 403 })), e)).rejects.toBeInstanceOf(GmailAuthError);
  });
  it("recognises Gmail's sending limit", async () => {
    await expect(sendEmail(failWith(Object.assign(new Error("User-rate limit exceeded"), { code: 429 })), e)).rejects.toBeInstanceOf(GmailQuotaError);
    await expect(sendEmail(failWith(Object.assign(new Error("Daily user sending limit exceeded"), { code: 403 })), e)).rejects.toBeInstanceOf(GmailQuotaError);
  });
  it("recognises a bad recipient", async () => {
    await expect(sendEmail(failWith(Object.assign(new Error("Invalid To header"), { code: 400 })), e)).rejects.toBeInstanceOf(GmailRecipientError);
  });
});

describe("checkReplies", () => {
  const msg = (from: string, body = "") => ({ from, body });
  it("classifies replies, opt-outs and bounces", async () => {
    const api: GmailApi = {
      send: vi.fn(),
      getThread: vi.fn(async (id: string) => ({
        t1: [msg("Ben <ben@x.com>"), msg("Maya Lee <maya@acme.com>", "Sure, let's talk Tuesday")],
        t2: [msg("Ben <ben@x.com>"), msg("sam@globex.com", "Not interested, thanks")],
        t3: [msg("Ben <ben@x.com>")],
        t4: [msg("Ben <ben@x.com>"), msg("Assistant <ea@acme.com>", "Maya asked me to set up a call")],
      })[id] ?? []),
      search: vi.fn().mockResolvedValue([{ from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", body: "Address not found. Your message wasn't delivered to gone@initech.com because the address couldn't be found" }]),
    };
    const out = await checkReplies(api, "ben@x.com", [
      { threadId: "t1", contactEmail: "maya@acme.com" },
      { threadId: "t2", contactEmail: "sam@globex.com" },
      { threadId: "t3", contactEmail: "gone@initech.com" },
      { threadId: "t4", contactEmail: "lee@acme.com" },
    ]);
    expect(out.replied.sort()).toEqual(["lee@acme.com", "maya@acme.com", "sam@globex.com"]);
    expect(out.optOuts).toEqual(["sam@globex.com"]);
    expect(out.bounced).toEqual(["gone@initech.com"]);
  });
});

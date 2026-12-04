import { describe, it, expect } from "vitest";
import { newExtensionToken, hashToken, bearerToken, pickLinkedInDrafts, type DraftRow } from "@/lib/linkedin/extension";

describe("extension tokens", () => {
  it("creates a long random token and stores only its hash", () => {
    const { token, hash } = newExtensionToken();
    expect(token).toMatch(/^fhr_[0-9a-f]{64}$/);
    expect(hash).toBe(hashToken(token));
    expect(hash).not.toContain(token.slice(4));
  });
  it("reads a bearer token from the request", () => {
    expect(bearerToken(new Request("http://x", { headers: { authorization: "Bearer fhr_abc" } }))).toBe("fhr_abc");
    expect(bearerToken(new Request("http://x"))).toBeNull();
  });
});

describe("pickLinkedInDrafts", () => {
  const row = (o: Partial<DraftRow> = {}): DraftRow => ({ matchId: 1, contactId: 1, text: "Hi", fullName: "Maya", title: "Director", linkedinUrl: "https://www.linkedin.com/in/maya", email: "maya@acme.com", companyId: 1, company: "Acme", role: "Designer", score: 80, ...o });
  it("keeps drafts with a LinkedIn profile, best matches first, one per person", () => {
    const out = pickLinkedInDrafts([row({ score: 70 }), row({ contactId: 2, score: 90, linkedinUrl: "https://www.linkedin.com/in/sam" }), row({ contactId: 3, linkedinUrl: null }), row({ matchId: 2, score: 95 })], { doNotContact: [], repliedCompanies: [] }, 25);
    expect(out.map((d) => [d.matchId, d.contactId])).toEqual([[2, 1], [1, 2]]);
  });
  it("leaves out people who opted out and companies that already replied", () => {
    const out = pickLinkedInDrafts([row({ email: "MAYA@acme.com" }), row({ contactId: 2, companyId: 9, linkedinUrl: "https://www.linkedin.com/in/x" })], { doNotContact: ["maya@acme.com"], repliedCompanies: [9] }, 25);
    expect(out).toEqual([]);
  });
  it("only accepts real LinkedIn profile links", () => {
    expect(pickLinkedInDrafts([row({ linkedinUrl: "javascript:alert(1)" })], { doNotContact: [], repliedCompanies: [] }, 25)).toEqual([]);
  });
  it("caps how many it hands out", () => {
    const many = Array.from({ length: 40 }, (_, i) => row({ contactId: i, linkedinUrl: `https://www.linkedin.com/in/p${i}` }));
    expect(pickLinkedInDrafts(many, { doNotContact: [], repliedCompanies: [] }, 25)).toHaveLength(25);
  });
});

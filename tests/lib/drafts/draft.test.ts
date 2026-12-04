import { describe, it, expect, vi } from "vitest";
import { draftOutreach, OPT_OUT_LINE } from "@/lib/drafts/draft";
import type { Contact, Posting } from "@/lib/types";

const contact: Contact = { fullName: "Maya Lee", title: "Director of Design", email: "maya@acme.com", emailStatus: "valid", phone: null, location: null, source: "pdl" };
const posting: Posting = { externalId: "1", title: "Product Designer", location: "NYC", remote: false, salaryMin: null, salaryMax: null, description: "Design our checkout.", applyUrl: "u", postedAt: null };
const input = { user: { fullName: "Ben Strain", resume: "resume" }, contact, posting, company: { name: "Acme", domain: "acme.com", about: "Acme builds rockets." } };
const words = (s: string) => s.trim().split(/\s+/).length;
const good = { subject: "Product Designer role", email: "Hi Maya, I saw Acme is rebuilding checkout. I led a checkout redesign that lifted conversion 12%. Could we talk?", followups: ["Sharing my case study: link.", "One more idea for checkout.", "Last note from me."], text: "Hi Maya, Ben here. Applied for Product Designer at Acme, would love 10 min." };

describe("draftOutreach", () => {
  it("passes company facts and the contact's role to the model", async () => {
    const ask = vi.fn().mockResolvedValue(good);
    await draftOutreach(input, ask);
    const prompt = ask.mock.calls[0][0].user as string;
    expect(prompt).toContain("Acme builds rockets.");
    expect(prompt).toContain("Director of Design");
  });

  it("signs every email and follow-up with the user's name and the opt-out line", async () => {
    const out = await draftOutreach(input, vi.fn().mockResolvedValue(good));
    for (const body of [out.email, ...out.followups]) {
      expect(body.endsWith(`Ben Strain\n\n${OPT_OUT_LINE}`)).toBe(true);
    }
    expect(out.subject).toBe("Product Designer role");
  });

  it("keeps the first email at most 120 words and follow-ups at most 60 (before the signature)", async () => {
    const long = { ...good, email: "word. ".repeat(200), followups: ["x. ".repeat(100), "y.", "z."] };
    const ask = vi.fn().mockResolvedValue(long);
    const out = await draftOutreach(input, ask);
    expect(ask).toHaveBeenCalledTimes(2); // retried once for length
    expect(words(out.email.split("\n\nBen Strain")[0])).toBeLessThanOrEqual(120);
    expect(words(out.followups[0].split("\n\nBen Strain")[0])).toBeLessThanOrEqual(60);
  });

  it("keeps the text message at most 300 characters", async () => {
    const out = await draftOutreach(input, vi.fn().mockResolvedValue({ ...good, text: "a".repeat(500) }));
    expect(out.text.length).toBeLessThanOrEqual(300);
  });

  it("throws when the model gives nothing usable, so the match is retried tomorrow", async () => {
    await expect(draftOutreach(input, vi.fn().mockResolvedValue(null))).rejects.toThrow(/draft/);
  });
});

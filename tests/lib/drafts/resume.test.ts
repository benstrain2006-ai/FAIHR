import { describe, it, expect, vi } from "vitest";
import { tailorResume } from "@/lib/drafts/resume";
import type { Posting } from "@/lib/types";

const original = "Jane Doe\nSenior Designer, Globex Corporation, 2020-2026\nB.A. Design, State University\nSkills: Figma, user research";
const posting: Posting = { externalId: "1", title: "Product Designer", location: null, remote: true, salaryMin: null, salaryMax: null, description: "Figma, prototyping", applyUrl: "u", postedAt: null };

describe("tailorResume", () => {
  it("returns the tailored text and a PDF", async () => {
    const ask = vi.fn().mockResolvedValue({ resume: "Jane Doe\nSenior Product Designer, Globex Corporation\nFigma, user research", employers: ["Globex Corporation"], schools: ["State University"] });
    const out = await tailorResume(original, posting, ask);
    expect(out.text).toContain("Senior Product Designer");
    expect(out.tailored).toBe(true);
    expect(out.pdf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("rejects a draft that invents an employer, retries once, then falls back to the original", async () => {
    const bad = { resume: "Jane Doe\nDesigner at Hooli", employers: ["Hooli"], schools: [] };
    const ask = vi.fn().mockResolvedValue(bad);
    const out = await tailorResume(original, posting, ask);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(out.text).toBe(original);
    expect(out.tailored).toBe(false);
  });

  it("rejects a draft that adds a degree the original doesn't have", async () => {
    const ask = vi.fn()
      .mockResolvedValueOnce({ resume: "Jane Doe\nMBA, State University\nGlobex Corporation", employers: ["Globex Corporation"], schools: ["State University"] })
      .mockResolvedValueOnce({ resume: "Jane Doe\nB.A. Design\nGlobex Corporation", employers: ["Globex Corporation"], schools: [] });
    const out = await tailorResume(original, posting, ask);
    expect(out.text).toBe("Jane Doe\nB.A. Design\nGlobex Corporation");
  });

  it("handles characters the PDF font can't draw", async () => {
    const ask = vi.fn().mockResolvedValue({ resume: "Jane Doe → Globex Corporation ✓ 设计", employers: ["Globex Corporation"], schools: [] });
    const out = await tailorResume(original, posting, ask);
    expect(out.pdf.length).toBeGreaterThan(100);
  });
});

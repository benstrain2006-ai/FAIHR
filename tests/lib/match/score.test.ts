import { describe, it, expect, vi } from "vitest";
import { scoreFit } from "@/lib/match/score";
import type { Criteria, Posting } from "@/lib/types";

const c: Criteria = { titles: ["Designer"], locations: [], remoteOk: true, seniority: [], mustHave: [], dealBreakers: [] };
const p: Posting = { externalId: "1", title: "Designer", location: null, remote: true, salaryMin: null, salaryMax: null, description: "Design", applyUrl: "u", postedAt: null };

describe("scoreFit", () => {
  it("returns the model's score and reasons", async () => {
    const ask = vi.fn().mockResolvedValue({ score: 82, reasons: "Strong portfolio match" });
    expect(await scoreFit("resume", p, c, ask)).toEqual({ score: 82, reasons: "Strong portfolio match" });
    expect(ask.mock.calls[0][0].user).toContain("resume");
  });
  it("clamps scores into 0-100", async () => {
    expect((await scoreFit("r", p, c, vi.fn().mockResolvedValue({ score: 140, reasons: "x" }))).score).toBe(100);
    expect((await scoreFit("r", p, c, vi.fn().mockResolvedValue({ score: -5, reasons: "x" }))).score).toBe(0);
  });
  it("scores 0 when the model output is unusable", async () => {
    expect(await scoreFit("r", p, c, vi.fn().mockResolvedValue(null))).toEqual({ score: 0, reasons: "could not score" });
    expect(await scoreFit("r", p, c, vi.fn().mockResolvedValue({ score: "high" }))).toEqual({ score: 0, reasons: "could not score" });
  });
});

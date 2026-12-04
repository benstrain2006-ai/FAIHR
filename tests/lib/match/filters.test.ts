import { describe, it, expect } from "vitest";
import { passesFilters } from "@/lib/match/filters";
import type { Criteria, Posting } from "@/lib/types";

const c: Criteria = { titles: ["Product Designer"], locations: ["New York"], remoteOk: true, salaryMin: 120000, seniority: [], mustHave: [], dealBreakers: ["commission only"] };
const p = (o: Partial<Posting>): Posting => ({ externalId: "1", title: "Senior Product Designer", location: "New York, NY", remote: false, salaryMin: null, salaryMax: null, description: "", applyUrl: "u", postedAt: null, ...o });

describe("passesFilters", () => {
  it("accepts a title containing a wanted title, case-insensitively", () => expect(passesFilters(p({ title: "senior PRODUCT designer" }), c)).toBe(true));
  it("rejects a non-matching title", () => expect(passesFilters(p({ title: "Account Executive" }), c)).toBe(false));
  it("accepts a matching location", () => expect(passesFilters(p({ location: "New York, NY" }), c)).toBe(true));
  it("accepts any location when remote and remote is OK", () => expect(passesFilters(p({ location: "Remote - US", remote: true }), c)).toBe(true));
  it("rejects remote when the user isn't open to remote", () => expect(passesFilters(p({ location: "Remote", remote: true }), { ...c, remoteOk: false })).toBe(false));
  it("rejects other locations", () => expect(passesFilters(p({ location: "Austin, TX" }), c)).toBe(false));
  it("accepts any location when the user listed none", () => expect(passesFilters(p({ location: "Austin, TX" }), { ...c, locations: [] })).toBe(true));
  it("rejects deal-breaker words in the description", () => expect(passesFilters(p({ description: "This role is Commission Only." }), c)).toBe(false));
  it("rejects a known max salary below the floor", () => expect(passesFilters(p({ salaryMax: 100000 }), c)).toBe(false));
  it("keeps postings with unknown salary", () => expect(passesFilters(p({ salaryMax: null }), c)).toBe(true));
  it("requires every must-have keyword", () => {
    expect(passesFilters(p({ description: "Figma daily" }), { ...c, mustHave: ["figma", "prototyping"] })).toBe(false);
    expect(passesFilters(p({ description: "Figma and prototyping" }), { ...c, mustHave: ["figma", "prototyping"] })).toBe(true);
  });
});

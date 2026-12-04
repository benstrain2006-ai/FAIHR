import { describe, it, expect, vi, afterEach } from "vitest";
import gh from "./fixtures/greenhouse.json";
import lv from "./fixtures/lever.json";
import ab from "./fixtures/ashby.json";
import { fetchGreenhouse } from "@/lib/jobs/sources/greenhouse";
import { fetchLever } from "@/lib/jobs/sources/lever";
import { fetchAshby } from "@/lib/jobs/sources/ashby";

function mockFetch(body: unknown, status = 200) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status }));
}
afterEach(() => vi.restoreAllMocks());

describe("fetchGreenhouse", () => {
  it("maps jobs to postings, strips HTML and parses salary from text", async () => {
    const f = mockFetch(gh);
    const out = await fetchGreenhouse("acme");
    expect(f.mock.calls[0][0]).toBe("https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true");
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ externalId: "4001", title: "Senior Product Designer", remote: true, applyUrl: "https://boards.greenhouse.io/acme/jobs/4001", salaryMin: 150000, salaryMax: 180000 });
    expect(out[0].description).toBe("Design great things. Salary: $150,000 - $180,000");
    expect(out[1]).toMatchObject({ remote: false, location: "New York, NY", salaryMin: null, salaryMax: null });
  });

  it("throws on a missing board", async () => {
    mockFetch({ status: 404 }, 404);
    await expect(fetchGreenhouse("nope")).rejects.toThrow(/404/);
  });
});

describe("fetchLever", () => {
  it("maps postings, using workplaceType and salaryRange", async () => {
    mockFetch(lv);
    const out = await fetchLever("globex");
    expect(out[0]).toMatchObject({ externalId: "aa-11", title: "Backend Engineer", location: "Austin, TX", remote: false, salaryMin: 140000, salaryMax: 170000, applyUrl: "https://jobs.lever.co/globex/aa-11/apply" });
    expect(out[1]).toMatchObject({ remote: true, salaryMin: null });
  });
});

describe("fetchAshby", () => {
  it("maps jobs, using isRemote and compensation", async () => {
    mockFetch(ab);
    const out = await fetchAshby("initech");
    expect(out[0]).toMatchObject({ externalId: "b7c1", remote: false, salaryMin: 110000, salaryMax: 130000, applyUrl: "https://jobs.ashbyhq.com/initech/b7c1/application" });
    expect(out[1]).toMatchObject({ remote: true, salaryMin: null });
  });
});

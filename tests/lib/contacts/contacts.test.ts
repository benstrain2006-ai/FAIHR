import { describe, it, expect, vi, afterEach } from "vitest";
import { departmentFor, pdlProvider, fetchCompanyAbout } from "@/lib/contacts/pdl";
import { hunterFindEmail, verifyEmail } from "@/lib/contacts/hunter";
import { getContacts, type ContactCache } from "@/lib/contacts/lookup";
import type { Contact } from "@/lib/types";

afterEach(() => vi.restoreAllMocks());
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("departmentFor", () => {
  it.each([
    ["Senior Backend Engineer", "engineering"],
    ["Product Designer", "design"],
    ["Account Executive", "sales"],
    ["Growth Marketing Manager", "marketing"],
    ["Product Manager", "product"],
    ["Data Analyst", "engineering"],
    ["Office Coordinator", null],
  ])("%s -> %s", (title, dept) => expect(departmentFor(title)).toBe(dept));
});

describe("pdlProvider.findHiringManagers", () => {
  it("searches managers+ and recruiters at the company and maps results", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      json({ status: 200, data: [{ full_name: "maya lee", job_title: "director of engineering", work_email: "maya@acme.com", mobile_phone: "+15551234567", location_name: "new york, new york, united states", linkedin_url: "linkedin.com/in/mayalee" }] }),
    );
    const out = await pdlProvider("KEY").findHiringManagers({ name: "Acme", domain: "acme.com" }, "engineering");
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.peopledatalabs.com/v5/person/search");
    expect((init as RequestInit).headers).toMatchObject({ "X-Api-Key": "KEY" });
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body.size).toBe(3);
    expect(JSON.stringify(body.query)).toContain("acme.com");
    expect(JSON.stringify(body.query)).toContain("human_resources");
    expect(out[0]).toEqual({ fullName: "Maya Lee", title: "director of engineering", email: "maya@acme.com", emailStatus: null, phone: "+15551234567", linkedinUrl: "https://www.linkedin.com/in/mayalee", location: "new york, new york, united states", source: "pdl", rank: 1 });
  });

  it("returns [] when PDL finds nobody (404)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ status: 404, error: { type: "not_found" } }, 404));
    expect(await pdlProvider("KEY").findHiringManagers({ name: "A", domain: "a.com" }, null)).toEqual([]);
  });
});

describe("fetchCompanyAbout", () => {
  it("returns a short summary line", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ status: 200, summary: "Acme builds rockets.", industry: "aviation & aerospace", size: "201-500" }));
    expect(await fetchCompanyAbout("KEY", "acme.com")).toBe("Acme builds rockets. Industry: aviation & aerospace. Size: 201-500 employees.");
  });
});

describe("hunter", () => {
  it("finds an email by name and domain", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ data: { email: "maya@acme.com", score: 91 } }));
    expect(await hunterFindEmail("HK", "Maya Lee", "acme.com")).toBe("maya@acme.com");
    expect(String(f.mock.calls[0][0])).toContain("first_name=Maya&last_name=Lee");
  });
  it("maps verifier statuses, treating webmail/disposable as unknown", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json({ data: { status: "valid" } })).mockResolvedValueOnce(json({ data: { status: "disposable" } }));
    expect(await verifyEmail("HK", "a@b.com")).toBe("valid");
    expect(await verifyEmail("HK", "a@b.com")).toBe("unknown");
  });
});

describe("getContacts", () => {
  const person = (o: Partial<Contact> = {}): Contact => ({ fullName: "Maya Lee", title: "Director", email: "maya@acme.com", emailStatus: null, phone: null, location: null, source: "pdl", ...o });
  function memCache(): ContactCache & { saved: Contact[] | null } {
    let saved: Contact[] | null = null;
    return {
      get saved() { return saved; },
      async get() { return saved; },
      async put(_c, _d, contacts) { saved = contacts; return contacts; },
    };
  }
  const company = { id: 1, name: "Acme", domain: "acme.com" };

  it("falls back to Hunter for people without an email, verifies all, and caches", async () => {
    const cache = memCache();
    const provider = { findHiringManagers: vi.fn().mockResolvedValue([person(), person({ fullName: "Sam Roe", email: null })]) };
    const findEmail = vi.fn().mockResolvedValue("sam@acme.com");
    const verify = vi.fn().mockResolvedValueOnce("valid").mockResolvedValueOnce("accept_all");
    const out = await getContacts(company, "Backend Engineer", { cache, provider, findEmail, verify });
    expect(findEmail).toHaveBeenCalledWith("Sam Roe", "acme.com");
    expect(out.map((c) => [c.email, c.emailStatus, c.source])).toEqual([["maya@acme.com", "valid", "pdl"], ["sam@acme.com", "accept_all", "hunter"]]);
    expect(cache.saved).toHaveLength(2);
  });

  it("reuses cached contacts without calling any provider", async () => {
    const cache = memCache();
    await cache.put(1, "engineering", [person({ emailStatus: "valid" })]);
    const provider = { findHiringManagers: vi.fn() };
    const out = await getContacts(company, "Backend Engineer", { cache, provider, findEmail: vi.fn(), verify: vi.fn() });
    expect(out).toHaveLength(1);
    expect(provider.findHiringManagers).not.toHaveBeenCalled();
  });
});

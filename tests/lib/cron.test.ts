import { describe, it, expect, beforeEach } from "vitest";
import { authorizedCron } from "@/lib/cron";

describe("authorizedCron", () => {
  beforeEach(() => { process.env.CRON_SECRET = "s3cret"; });
  it("rejects requests without the secret", () => expect(authorizedCron(new Request("http://x"))).toBe(false));
  it("rejects a wrong secret", () => expect(authorizedCron(new Request("http://x", { headers: { authorization: "Bearer nope" } }))).toBe(false));
  it("accepts the right secret", () => expect(authorizedCron(new Request("http://x", { headers: { authorization: "Bearer s3cret" } }))).toBe(true));
  it("rejects everything when no secret is configured", () => {
    delete process.env.CRON_SECRET;
    expect(authorizedCron(new Request("http://x", { headers: { authorization: "Bearer undefined" } }))).toBe(false);
  });
});

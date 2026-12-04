import { describe, it, expect, vi } from "vitest";
import { fetchAll, likeExact } from "@/lib/store/supabase";

describe("fetchAll", () => {
  it("pages past Supabase's 1,000-row limit", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({ i }));
    const page = vi.fn(async (a: number, b: number) => ({ data: rows.slice(a, b + 1), error: null }));
    expect(await fetchAll(page)).toHaveLength(2500);
    expect(page).toHaveBeenCalledTimes(3);
  });
  it("throws on an error", async () => {
    await expect(fetchAll(async () => ({ data: null, error: { message: "boom" } }))).rejects.toThrow("boom");
  });
});

describe("likeExact", () => {
  it("escapes wildcards so an underscore doesn't match any character", () => {
    expect(likeExact("a_b%c@x.com")).toBe("a\\_b\\%c@x.com");
  });
});

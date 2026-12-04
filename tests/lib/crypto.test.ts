import { describe, it, expect } from "vitest";
import { encrypt, decrypt } from "@/lib/crypto";

describe("crypto keys", () => {
  it("accepts a base64 32-byte key", () => {
    const key = Buffer.alloc(32, 7).toString("base64");
    expect(decrypt(encrypt("secret", key), key)).toBe("secret");
  });

  it("accepts any long password as the key", () => {
    const key = "correct-horse-battery-staple-2026";
    expect(decrypt(encrypt("secret", key), key)).toBe("secret");
    expect(() => decrypt(encrypt("secret", key), "a-different-long-password")).toThrow();
  });

  it("rejects a short password", () => {
    expect(() => encrypt("secret", "short")).toThrow(/at least 16/);
  });
});

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** A base64 32-byte key is used as-is; any other key of 16+ characters is treated as a password and hashed to 32 bytes. */
function keyBytes(key: string): Buffer {
  const raw = Buffer.from(key, "base64");
  if (raw.length === 32 && raw.toString("base64") === key) return raw;
  if (key.length < 16) throw new Error("TOKEN_ENCRYPTION_KEY must be at least 16 characters");
  return createHash("sha256").update(key, "utf8").digest();
}

/** AES-256-GCM. keyB64 is a base64-encoded 32-byte key or a 16+ character password. Output: base64(iv | tag | ciphertext). */
export function encrypt(plain: string, keyB64: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(keyB64), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function decrypt(blob: string, keyB64: string): string {
  const buf = Buffer.from(blob, "base64");
  const decipher = createDecipheriv("aes-256-gcm", keyBytes(keyB64), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}

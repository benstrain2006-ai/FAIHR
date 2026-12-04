import { adminClient } from "@/lib/supabase/admin";
import { bearerToken, hashToken } from "./extension";

/** Resolves the extension's bearer token to a user id, or null. */
export async function extensionUser(req: Request): Promise<string | null> {
  const token = bearerToken(req);
  if (!token) return null;
  const { data } = await adminClient().from("extension_tokens").select("user_id").eq("token_hash", hashToken(token)).maybeSingle();
  return data?.user_id ?? null;
}

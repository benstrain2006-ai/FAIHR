import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

/** Service-role client for cron jobs. Bypasses row-level security: never expose to the browser. */
export function adminClient() {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });
}

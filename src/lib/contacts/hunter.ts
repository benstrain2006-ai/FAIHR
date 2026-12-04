import type { EmailStatus } from "@/lib/types";

const BASE = "https://api.hunter.io/v2";

export async function hunterFindEmail(apiKey: string, fullName: string, domain: string): Promise<string | null> {
  const [first, ...rest] = fullName.trim().split(/\s+/);
  const params = new URLSearchParams({ domain, first_name: first, last_name: rest.join(" "), api_key: apiKey });
  const res = await fetch(`${BASE}/email-finder?${params}`);
  if (!res.ok) return null;
  const body = (await res.json()) as { data?: { email?: string | null } };
  return body.data?.email ?? null;
}

export async function verifyEmail(apiKey: string, email: string): Promise<EmailStatus> {
  const res = await fetch(`${BASE}/email-verifier?${new URLSearchParams({ email, api_key: apiKey })}`);
  if (!res.ok) return "unknown";
  const status = ((await res.json()) as { data?: { status?: string } }).data?.status;
  return status === "valid" || status === "invalid" || status === "accept_all" ? status : "unknown";
}

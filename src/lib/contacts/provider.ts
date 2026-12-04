import type { Contact } from "@/lib/types";

export interface ContactProvider {
  findHiringManagers(company: { domain: string; name: string }, department: string | null): Promise<Contact[]>;
}

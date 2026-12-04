import type { Contact, EmailStatus } from "@/lib/types";
import type { ContactProvider } from "./provider";
import { departmentFor } from "./pdl";

export const CONTACT_CACHE_DAYS = 30;

/** Contacts are cached per company and department so users looking at the same company share lookups. */
export interface ContactCache {
  get(companyId: number, department: string | null): Promise<Contact[] | null>;
  /** Saves contacts and returns them with their database ids. */
  put(companyId: number, department: string | null, contacts: Contact[]): Promise<Contact[]>;
}

export interface LookupDeps {
  cache: ContactCache;
  provider: ContactProvider;
  findEmail: (fullName: string, domain: string) => Promise<string | null>;
  verify: (email: string) => Promise<EmailStatus>;
}

export async function getContacts(company: { id: number; name: string; domain: string }, postingTitle: string, deps: LookupDeps): Promise<Contact[]> {
  const department = departmentFor(postingTitle);
  const cached = await deps.cache.get(company.id, department);
  if (cached) return cached;

  const people = await deps.provider.findHiringManagers(company, department);
  const contacts: Contact[] = [];
  for (const p of people) {
    let { email, source } = p;
    if (!email) {
      email = await deps.findEmail(p.fullName, company.domain);
      if (email) source = "hunter";
    }
    const emailStatus = email ? await deps.verify(email) : null;
    contacts.push({ ...p, email, source, emailStatus, companyId: company.id });
  }
  return deps.cache.put(company.id, department, contacts);
}

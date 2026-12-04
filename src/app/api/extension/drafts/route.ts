import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { extensionUser } from "@/lib/linkedin/auth";
import { pickLinkedInDrafts, type DraftRow } from "@/lib/linkedin/extension";
import { fetchAll } from "@/lib/store/supabase";

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function GET(req: Request) {
  const userId = await extensionUser(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = adminClient();
  const [rows, dnc, replied] = await Promise.all([
    fetchAll((a, b) =>
      db.from("outreach_drafts")
        .select("match_id, contact_id, text_message, contacts!inner(full_name, title, linkedin_url, email, company_id, companies(name)), matches!inner(score, postings(title))")
        .eq("user_id", userId).is("linkedin_sent_at", null).not("contacts.linkedin_url", "is", null)
        .order("match_id").order("contact_id").range(a, b),
    ),
    fetchAll((a, b) => db.from("do_not_contact").select("email").eq("user_id", userId).order("email").range(a, b)),
    fetchAll((a, b) => db.from("messages").select("contacts(company_id)").eq("user_id", userId).eq("status", "replied").order("id").range(a, b)),
  ]);
  const drafts: DraftRow[] = rows.map((r: any) => ({
    matchId: r.match_id, contactId: r.contact_id, text: r.text_message,
    fullName: r.contacts.full_name, title: r.contacts.title, linkedinUrl: r.contacts.linkedin_url, email: r.contacts.email,
    companyId: r.contacts.company_id, company: r.contacts.companies?.name ?? "", role: r.matches.postings?.title ?? "", score: r.matches.score,
  }));
  const picked = pickLinkedInDrafts(drafts, { doNotContact: dnc.map((d: any) => d.email), repliedCompanies: replied.map((r: any) => r.contacts?.company_id) }, 25);
  return NextResponse.json({ drafts: picked.map(({ email: _e, ...rest }) => rest) });
}

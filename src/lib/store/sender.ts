import type { SupabaseClient } from "@supabase/supabase-js";
import type { OutboundMessage, SenderStore } from "@/lib/sender/run";
import { fetchAll, must } from "./supabase";

/* eslint-disable @typescript-eslint/no-explicit-any */
const DAY = 86_400_000;
const EARLY_STATUSES = ["saved", "applied", "contacted"];

export function supabaseSenderStore(db: SupabaseClient): SenderStore {
  return {
    async listSenders() {
      const profiles = await fetchAll((a, b) => db.from("profiles").select("*").eq("autosend_enabled", true).order("user_id").range(a, b));
      if (!profiles.length) return [];
      const tokens = await fetchAll((a, b) => db.from("gmail_tokens").select("user_id, email").in("user_id", profiles.map((p: any) => p.user_id)).order("user_id").range(a, b));
      const emailOf = new Map(tokens.map((t: any) => [t.user_id, t.email]));
      return profiles.map((r: any) => ({
        userId: r.user_id,
        fullName: r.full_name ?? "",
        fromEmail: emailOf.get(r.user_id) ?? "",
        timezone: r.timezone,
        autosendEnabled: r.autosend_enabled,
        autosendEnabledAt: r.autosend_enabled_at ? new Date(r.autosend_enabled_at) : null,
        templateApproved: r.template_approved,
        dailyMax: r.daily_max,
        sequenceLength: r.sequence_length,
        pausedReason: r.paused_reason,
      }));
    },

    async loadState(userId) {
      const since = new Date(Date.now() - 45 * DAY).toISOString();
      const select = "*, contacts(email, email_status, source, location, company_id), matches(score, tailored_resume_path)";
      // Working set: everything still queued, plus threads started in the last 45 days (sequence + reply checks).
      const [queued, recent] = await Promise.all([
        fetchAll((a, b) => db.from("messages").select(select).eq("user_id", userId).eq("channel", "email").eq("status", "queued").order("id").range(a, b)),
        fetchAll((a, b) => db.from("messages").select(select).eq("user_id", userId).eq("channel", "email").neq("status", "queued").gte("created_at", since).order("id").range(a, b)),
      ]);
      const rows = [...queued, ...recent];
      const pairs = new Set(rows.map((r: any) => `${r.match_id}:${r.contact_id}`));
      const matchIds = [...new Set(rows.map((r: any) => r.match_id))];
      const drafts = matchIds.length
        ? await fetchAll((a, b) => db.from("outreach_drafts").select("match_id, contact_id, followups").eq("user_id", userId).in("match_id", matchIds).order("match_id").order("contact_id").range(a, b))
        : [];
      const followupsFor = new Map<string, string[]>(drafts.filter((d: any) => pairs.has(`${d.match_id}:${d.contact_id}`)).map((d: any) => [`${d.match_id}:${d.contact_id}`, d.followups]));
      const dnc = await fetchAll((a, b) => db.from("do_not_contact").select("email").eq("user_id", userId).order("email").range(a, b));
      // All-time first emails: who this user has ever contacted, and which companies ever replied.
      const history = await fetchAll((a, b) =>
        db.from("messages").select("status, sent_at, contacts(email, company_id)").eq("user_id", userId).eq("step", 1).not("sent_at", "is", null).order("id").range(a, b),
      );

      const messages: OutboundMessage[] = rows.map((r: any) => ({
        id: r.id,
        contactId: r.contact_id,
        contactEmail: r.contacts?.email ?? null,
        contactLocation: r.contacts?.location ?? null,
        emailStatus: r.contacts?.email_status ?? null,
        source: r.contacts?.source ?? "pdl",
        companyId: r.contacts?.company_id,
        matchId: r.match_id,
        score: r.matches?.score ?? 0,
        step: r.step,
        status: r.status,
        subject: r.subject ?? "",
        body: r.body ?? "",
        threadId: r.gmail_thread_id,
        notBefore: r.not_before ? new Date(r.not_before) : null,
        sentAt: r.sent_at ? new Date(r.sent_at) : null,
        followups: followupsFor.get(`${r.match_id}:${r.contact_id}`) ?? [],
        resumePath: r.matches?.tailored_resume_path ?? null,
      }));
      return {
        messages,
        doNotContact: dnc.map((d: any) => d.email),
        companyHistory: history
          .filter((h: any) => h.contacts?.email)
          .map((h: any) => ({ companyId: h.contacts.company_id, email: String(h.contacts.email).toLowerCase(), sentAt: new Date(h.sent_at), status: h.status })),
      };
    },

    async claim(id) {
      const r = must(await db.from("messages").update({ status: "sending" }).eq("id", id).eq("status", "queued").select("id"));
      return r.length === 1;
    },

    async recipientChecks(emails) {
      if (!emails.length) return { optedOut: new Set(), recentFirstSends: new Map() };
      const lowered = emails.map((e) => e.toLowerCase());
      const opted = await fetchAll((a, b) => db.from("global_do_not_contact").select("email").in("email", lowered).order("email").range(a, b));
      const weekAgo = new Date(Date.now() - 7 * DAY).toISOString();
      const sends = await fetchAll((a, b) =>
        db.from("messages").select("contacts!inner(email)").eq("step", 1).gte("sent_at", weekAgo).in("contacts.email", lowered).order("id").range(a, b),
      );
      const counts = new Map<string, number>();
      for (const s of sends) {
        const e = String(s.contacts.email).toLowerCase();
        counts.set(e, (counts.get(e) ?? 0) + 1);
      }
      return { optedOut: new Set(opted.map((o: any) => o.email)), recentFirstSends: counts };
    },

    async markSent(id, ids, at) {
      must(await db.from("messages").update({ status: "sent", gmail_message_id: ids.messageId, gmail_thread_id: ids.threadId, sent_at: at.toISOString() }).eq("id", id));
    },

    async setStatus(id, status, reason) {
      must(await db.from("messages").update({ status, skip_reason: reason ?? null }).eq("id", id));
    },

    async insertFollowup(userId, m) {
      const r = await db
        .from("messages")
        .insert({ user_id: userId, contact_id: m.contactId, match_id: m.matchId, step: m.step, channel: "email", subject: m.subject, body: m.body, status: "sending", gmail_thread_id: m.threadId, not_before: m.notBefore?.toISOString() })
        .select("id")
        .single();
      if (r.error?.code === "23505") return null; // unique (user, contact, step): another run already took it
      return must(r).id;
    },

    async pause(userId, reason) {
      must(await db.from("profiles").update({ paused_reason: reason }).eq("user_id", userId));
    },

    async addDoNotContact(userId, email) {
      must(await db.from("do_not_contact").upsert({ user_id: userId, email }, { ignoreDuplicates: true }));
      must(await db.from("global_do_not_contact").upsert({ email: email.toLowerCase() }, { ignoreDuplicates: true }));
    },

    async setMatchStatus(matchId, status) {
      // Never move a card backwards (e.g. from interview back to contacted).
      const allowedFrom = status === "contacted" ? ["saved", "applied"] : EARLY_STATUSES;
      must(await db.from("matches").update({ status }).eq("id", matchId).in("status", allowedFrom));
    },

    async resumePdf(path) {
      const r = await db.storage.from("resumes").download(path);
      return r.data ? Buffer.from(await r.data.arrayBuffer()) : null;
    },
  };
}

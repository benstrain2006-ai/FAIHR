import type { SupabaseClient } from "@supabase/supabase-js";
import type { OutboundMessage, SenderStore } from "@/lib/sender/run";
import { must } from "./supabase";

const DAY = 86_400_000;
const EARLY_STATUSES = ["saved", "applied", "contacted"];

export function supabaseSenderStore(db: SupabaseClient): SenderStore {
  return {
    async listSenders() {
      const rows = must(await db.from("profiles").select("*, gmail_tokens(email)").eq("autosend_enabled", true));
      return rows.map((r: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
        userId: r.user_id,
        fullName: r.full_name ?? "",
        fromEmail: r.gmail_tokens?.email ?? "",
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
      const since = new Date(Date.now() - 60 * DAY).toISOString();
      const rows = must(
        await db
          .from("messages")
          .select("*, contacts(email, email_status, source, location, company_id), matches(score, tailored_resume_path)")
          .eq("user_id", userId)
          .eq("channel", "email")
          .gte("created_at", since),
      );
      const drafts = must(await db.from("outreach_drafts").select("match_id, contact_id, followups").eq("user_id", userId));
      const followupsFor = new Map<string, string[]>(drafts.map((d: Record<string, any>) => [`${d.match_id}:${d.contact_id}`, d.followups])); // eslint-disable-line @typescript-eslint/no-explicit-any
      const dnc = must(await db.from("do_not_contact").select("email").eq("user_id", userId));
      const messages: OutboundMessage[] = rows.map((r: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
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
      return { messages, doNotContact: dnc.map((d: { email: string }) => d.email) };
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
        .insert({ user_id: userId, contact_id: m.contactId, match_id: m.matchId, step: m.step, channel: "email", subject: m.subject, body: m.body, status: "queued", gmail_thread_id: m.threadId, not_before: m.notBefore?.toISOString() })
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

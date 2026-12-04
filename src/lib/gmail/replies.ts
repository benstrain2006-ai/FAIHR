import { isAuthError, GmailAuthError, type GmailApi } from "./send";

const OPT_OUT = /\b(unsubscribe|not interested|remove me|stop (emailing|contacting|messaging)|please stop|^stop\b)/im;
const emailIn = (s: string) => (s.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0] ?? "").toLowerCase();

/**
 * A thread counts as replied when anyone other than the user (and other than a bounce robot) wrote in it,
 * so replies from an assistant, an alias or a forwarding address still stop the sequence.
 */
export async function checkReplies(api: GmailApi, ownEmail: string, sent: { threadId: string; contactEmail: string }[]) {
  const own = ownEmail.toLowerCase();
  const replied = new Set<string>();
  const optOuts = new Set<string>();
  const bounced = new Set<string>();
  try {
    for (const s of sent) {
      const contact = s.contactEmail.toLowerCase();
      for (const m of await api.getThread(s.threadId)) {
        const from = emailIn(m.from);
        if (!from || from === own || /mailer-daemon|postmaster/.test(from)) continue;
        replied.add(contact);
        if (OPT_OUT.test(m.body)) optOuts.add(contact);
      }
    }
    const watched = new Set(sent.map((s) => s.contactEmail.toLowerCase()));
    for (const m of await api.search("from:mailer-daemon newer_than:7d")) {
      for (const addr of m.body.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? []) {
        if (watched.has(addr.toLowerCase())) bounced.add(addr.toLowerCase());
      }
    }
  } catch (err) {
    if (isAuthError(err)) throw new GmailAuthError();
    throw err;
  }
  return { replied: [...replied], optOuts: [...optOuts], bounced: [...bounced] };
}

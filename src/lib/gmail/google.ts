import { google } from "googleapis";
import { env } from "@/lib/env";
import type { GmailApi, ThreadMessage } from "./send";

export const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"];

export function oauthClient() {
  return new google.auth.OAuth2(env("GOOGLE_CLIENT_ID"), env("GOOGLE_CLIENT_SECRET"), `${env("APP_URL")}/api/gmail/callback`);
}

export function gmailApi(refreshToken: string): GmailApi {
  const auth = oauthClient();
  auth.setCredentials({ refresh_token: refreshToken });
  const gmail = google.gmail({ version: "v1", auth });
  const header = (h: { name?: string | null; value?: string | null }[] | undefined, name: string) =>
    h?.find((x) => x.name?.toLowerCase() === name)?.value ?? "";

  return {
    async send(raw, threadId) {
      const r = await gmail.users.messages.send({ userId: "me", requestBody: { raw, threadId } });
      return { id: r.data.id!, threadId: r.data.threadId! };
    },
    async getThread(threadId) {
      const r = await gmail.users.threads.get({ userId: "me", id: threadId, format: "metadata", metadataHeaders: ["From"] });
      return (r.data.messages ?? []).map((m): ThreadMessage => ({ from: header(m.payload?.headers, "from"), body: m.snippet ?? "" }));
    },
    async search(q) {
      const list = await gmail.users.messages.list({ userId: "me", q, maxResults: 50 });
      const out: ThreadMessage[] = [];
      for (const m of list.data.messages ?? []) {
        const r = await gmail.users.messages.get({ userId: "me", id: m.id!, format: "metadata", metadataHeaders: ["From"] });
        out.push({ from: header(r.data.payload?.headers, "from"), body: r.data.snippet ?? "" });
      }
      return out;
    },
  };
}

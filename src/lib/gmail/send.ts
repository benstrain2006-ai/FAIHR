import { randomBytes } from "node:crypto";

export interface ThreadMessage { from: string; body: string }

/** The few Gmail operations FAIHR needs; the real one wraps googleapis, tests use fakes. */
export interface GmailApi {
  send(raw: string, threadId?: string): Promise<{ id: string; threadId: string }>;
  getThread(threadId: string): Promise<ThreadMessage[]>;
  search(query: string): Promise<ThreadMessage[]>;
}

export class GmailAuthError extends Error {
  constructor() {
    super("Gmail access was revoked, expired, or is missing a permission");
  }
}

/** Gmail's per-user sending limit was hit; try again later. */
export class GmailQuotaError extends Error {
  constructor() {
    super("Gmail sending limit reached");
  }
}

/** Gmail rejected this particular message (e.g. a malformed address). */
export class GmailRecipientError extends Error {}

export interface OutgoingEmail {
  from: string;
  to: string;
  subject: string;
  body: string;
  threadId?: string;
  attachment?: { filename: string; content: Buffer };
}

const encodeHeader = (s: string) => (/^[\x20-\x7E]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString("base64")}?=`);
const wrap76 = (b64: string) => b64.replace(/(.{76})/g, "$1\r\n");

export function buildMime(e: OutgoingEmail): string {
  const headers = [`From: ${e.from}`, `To: ${e.to}`, `Subject: ${encodeHeader(e.subject)}`, "MIME-Version: 1.0"];
  const textPart = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap76(Buffer.from(e.body).toString("base64"))];
  let lines: string[];
  if (!e.attachment) {
    lines = [...headers, ...textPart];
  } else {
    const b = `faihr_${randomBytes(8).toString("hex")}`;
    lines = [
      ...headers,
      `Content-Type: multipart/mixed; boundary="${b}"`,
      "",
      `--${b}`,
      ...textPart,
      `--${b}`,
      `Content-Type: application/pdf; name="${e.attachment.filename}"`,
      `Content-Disposition: attachment; filename="${e.attachment.filename}"`,
      "Content-Transfer-Encoding: base64",
      "",
      wrap76(e.attachment.content.toString("base64")),
      `--${b}--`,
    ];
  }
  return Buffer.from(lines.join("\r\n")).toString("base64url");
}

type GoogleError = { message?: string; response?: { status?: number; data?: { error?: string } }; code?: number; status?: number };
const statusOf = (e: GoogleError) => e?.code ?? e?.status ?? e?.response?.status;

function isAuthError(err: unknown): boolean {
  const e = err as GoogleError;
  const msg = e?.message ?? "";
  return (
    e?.response?.data?.error === "invalid_grant" ||
    /invalid_grant/.test(msg) ||
    statusOf(e) === 401 ||
    (statusOf(e) === 403 && /insufficient|scope|permission/i.test(msg))
  );
}

function isQuotaError(err: unknown): boolean {
  const e = err as GoogleError;
  return statusOf(e) === 429 || (statusOf(e) === 403 && /limit|quota|rate/i.test(e?.message ?? ""));
}

export async function sendEmail(api: GmailApi, e: OutgoingEmail): Promise<{ messageId: string; threadId: string }> {
  try {
    const r = await api.send(buildMime(e), e.threadId);
    return { messageId: r.id, threadId: r.threadId };
  } catch (err) {
    if (isAuthError(err)) throw new GmailAuthError();
    if (isQuotaError(err)) throw new GmailQuotaError();
    const status = statusOf(err as GoogleError);
    if (status === 400 || status === 404) throw new GmailRecipientError((err as Error).message);
    throw err;
  }
}

export { isAuthError };

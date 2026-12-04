# FAIHR MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A multi-user web app where job seekers set criteria once, and FAIHR finds matching postings daily, prepares applications, finds hiring managers, and emails them automatically every day within safe limits.

**Architecture:** One Next.js app (App Router, TypeScript) on Vercel. Supabase provides Postgres (with row-level security per user), auth and resume storage. Two Vercel Cron routes run the daily pipeline (fetch + match + find contacts + draft) and the daily sender. Outside services sit behind small adapter modules so they can be swapped and mocked in tests.

**Tech Stack:** Next.js 15, TypeScript, Supabase (`@supabase/supabase-js`, SQL migrations), Vitest, `@anthropic-ai/sdk` (model `claude-sonnet-5-5`), `googleapis` (Gmail), People Data Labs REST API, Hunter.io REST API (email finder + verifier), `pdf-parse`, Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-04-faihr-mvp-design.md` (copy of /mnt/project-files/faihr/2026-12-04-faihr-mvp-design.md)

## Global Constraints

- Never send an email unless the user has turned on auto-send AND approved their template.
- Hard ceiling: 50 new outreach emails per user per day. Ramp: day d since auto-send enabled (0-based) → cap = min(userMax, 15 + floor(d * 35 / 13)); so 15 on day 0, 50 by day 13. `userMax` ≤ 50.
- Sequence per contact: up to 4 emails total, the initial plus follow-ups on days 4, 9 and 16 after it, all in the same Gmail thread, each only if there's no reply. Nothing after the 4th. Sequence length (1–4) is a user setting, default 4.
- Per company: up to 3 contacts (the 3 best-matching hiring managers / recruiters). Contact k+1 starts 7 days after contact k if nobody at the company has replied. Any reply from anyone at the company stops all mail to that company for that user.
- Volume target stays: ~50 new first-emails per inbox per day after ramp-up.
- Tailored resumes may reword, reorder and emphasise, but never invent employers, titles, dates, degrees or skills not in the original resume.
- Stop all mail to a contact the moment a reply is detected. A reply containing "unsubscribe", "not interested", "remove me" or "stop" adds the address to the user's do-not-contact list permanently.
- Auto-pause a user's sending when, over the trailing 7 days, bounces / sent > 0.03 and sent ≥ 20.
- Only send to addresses Hunter's verifier marks `valid` (skip `invalid`, `unknown`, `accept_all` unless PDL also returned it).
- Never automate SMS. Texts are rendered as `sms:<number>?&body=<urlencoded>` links only.
- Never automate LinkedIn, Indeed, or application form submission. "Apply" opens the posting's apply URL.
- Send window: 9:00–11:00 local time of the contact (from contact location); fall back to the user's timezone.
- Every email ends with the user's real name and the line: "If this isn't relevant, just reply and I won't reach out again."
- All secrets in env vars: `ANTHROPIC_API_KEY`, `PDL_API_KEY`, `HUNTER_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `TOKEN_ENCRYPTION_KEY`.

## Review Focus

1. Cron route runs twice in a day (retry or manual) → no contact gets a duplicate email. Pinned by a unique index on `messages(user_id, contact_id, step)` and a test in Task 9.
2. A contact has no email or an unverifiable one → skipped, never sent, shown as "no email found". Test in Task 9.
3. User's Gmail access is revoked or expires → sending pauses for that user and the Today view shows "Reconnect Gmail". Test in Task 8.
4. Resume PDF can't be parsed (scanned image) → onboarding lets the user paste resume text instead. Test in Task 2.
5. Same hiring manager matches several postings at one company → emailed once (plus one follow-up), with the email mentioning the best-scoring posting. Test in Task 9.

---

## File structure

```
src/
  lib/db/schema.sql (supabase/migrations/0001_init.sql)   tables + RLS
  lib/types.ts                 shared domain types
  lib/jobs/sources/{greenhouse,lever,ashby}.ts   ATS fetchers → Posting
  lib/jobs/companies.json      seed list of {ats, token, name, domain}
  lib/jobs/ingest.ts           fetch all + upsert postings
  lib/match/filters.ts         hard filters (pure)
  lib/match/score.ts           Claude fit score
  lib/contacts/provider.ts     ContactProvider interface
  lib/contacts/pdl.ts, hunter.ts, lookup.ts (cache + fallback)
  lib/drafts/draft.ts          Claude email / follow-up / text / cover letter
  lib/gmail/{oauth,send,replies}.ts
  lib/sender/{caps,schedule,run}.ts
  lib/crypto.ts                encrypt/decrypt OAuth tokens
  app/(auth)/..., app/onboarding/..., app/today/..., app/pipeline/..., app/settings/...
  app/api/cron/pipeline/route.ts, app/api/cron/send/route.ts
  app/api/gmail/callback/route.ts
tests/ mirrors src/lib
```

### Task 1: Scaffold, schema and row-level security

**Files:** Create Next.js app, `supabase/migrations/0001_init.sql`, `src/lib/types.ts`, `vitest.config.ts`, `tests/db/rls.test.ts`

**Produces:** tables `profiles(user_id pk, full_name, resume_text, criteria jsonb, timezone, autosend_enabled bool, autosend_enabled_at timestamptz, template_approved bool, daily_max int default 50 check (daily_max between 1 and 50), paused_reason text)`, `companies(id, name, domain unique, ats, board_token)`, `postings(id, company_id, external_id, title, location, remote bool, salary_min, salary_max, description, apply_url, posted_at, unique(company_id, external_id))`, `matches(id, user_id, posting_id, score int, reasons text, status text check in ('saved','applied','contacted','replied','interview','offer','rejected'), unique(user_id, posting_id))`, `contacts(id, company_id, full_name, title, email, email_status, phone, location, source, fetched_at)`, `messages(id, user_id, contact_id, match_id, step int check (step between 1 and 4), channel text, subject, body, status text check in ('queued','sent','bounced','replied','skipped'), gmail_message_id, gmail_thread_id, sent_at, unique(user_id, contact_id, step))`, `do_not_contact(user_id, email, primary key(user_id,email))`, `gmail_tokens(user_id pk, refresh_token_enc, email)`. RLS: every user-owned table readable/writable only where `user_id = auth.uid()`; `companies`, `postings`, `contacts` readable by authenticated users, writable by service role only. Types in `types.ts`: `Posting`, `Criteria {titles: string[]; locations: string[]; remoteOk: boolean; salaryMin?: number; seniority: string[]; mustHave: string[]; dealBreakers: string[]}`, `Contact`, `Match`.

- [ ] Write `rls.test.ts` (against local Supabase): user A cannot select user B's `matches` or `messages`; inserting a second `messages` row with same (user, contact, step) fails.
- [ ] Run `npx vitest run tests/db` → FAIL (no tables).
- [ ] Write migration; `supabase start && supabase db reset`.
- [ ] Run tests → PASS. Commit `feat: schema and RLS`.

### Task 2: Sign-up and onboarding

**Files:** `app/(auth)/login/page.tsx`, `app/onboarding/page.tsx`, `src/lib/resume.ts`, `tests/lib/resume.test.ts`

**Produces:** `extractResumeText(pdf: Buffer): Promise<{text: string; ok: boolean}>` — ok=false when extracted text < 200 chars.

- [ ] Tests: a text PDF fixture returns ok=true with known phrase; an image-only PDF fixture returns ok=false.
- [ ] Run → FAIL. Implement with `pdf-parse`. Run → PASS.
- [ ] Onboarding page: Supabase email/Google sign-in; upload resume (store in Supabase Storage `resumes/{user_id}.pdf`); if ok=false show a textarea "Paste your resume text"; criteria form writing `profiles.criteria`; timezone auto-detected from browser.
- [ ] Commit `feat: onboarding`.

### Task 3: Job sources

**Files:** `src/lib/jobs/sources/{greenhouse,lever,ashby}.ts`, `src/lib/jobs/companies.json` (seed ≥ 50 tech companies), `src/lib/jobs/ingest.ts`, tests with recorded JSON fixtures.

**Produces:** `fetchGreenhouse(token)`, `fetchLever(site)`, `fetchAshby(board)` each `Promise<Posting[]>`; `ingestAll(): Promise<{inserted: number; updated: number}>`.
Endpoints: `https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`, `https://api.lever.co/v0/postings/{site}?mode=json`, `https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true`.

- [ ] Tests per source: fixture maps to Posting with title, location, apply_url, remote detected from location containing "Remote"; HTML stripped from description.
- [ ] Test `ingestAll` (mocked fetch, in-memory repo): running twice inserts once, second run updates 0 new.
- [ ] One failing company board (HTTP 404) doesn't stop the others; it's logged.
- [ ] Implement, PASS, commit `feat: ATS job sources`.

### Task 4: Matching

**Files:** `src/lib/match/filters.ts`, `src/lib/match/score.ts`, tests.

**Produces:** `passesFilters(p: Posting, c: Criteria): boolean`; `scoreFit(resume: string, p: Posting, c: Criteria): Promise<{score: number; reasons: string}>`.

- [ ] Filter tests: title must contain one of `criteria.titles` (case-insensitive); location matches one of `locations` OR (remote && remoteOk); rejects if any `dealBreakers` word in title/description; rejects if `salary_max` known and < `salaryMin`; unknown salary passes.
- [ ] Score tests (mocked Anthropic client): parses JSON `{score, reasons}`; clamps to 0–100; malformed model output → score 0, reasons "could not score".
- [ ] Implement; prompt asks for JSON only. Matches saved when score ≥ 60. PASS, commit.

### Task 5: Contact lookup

**Files:** `src/lib/contacts/{provider,pdl,hunter,lookup}.ts`, tests.

**Produces:** `interface ContactProvider { findHiringManagers(company: {domain: string; name: string}, department: string): Promise<Contact[]> }`; `verifyEmail(email): Promise<'valid'|'invalid'|'unknown'|'accept_all'>` (Hunter); `getContactsForMatch(matchId): Promise<Contact[]>`.

- [ ] PDL: Person Search with `job_company_website = domain`, `job_title_levels` in (manager, director, vp), `job_title_role` = department derived from posting title (engineering, sales, marketing, design, operations, finance, product, else `null`); also include `job_title_role = 'human_resources'` (recruiters); size 3. Test with fixture.
- [ ] Hunter fallback: when PDL returns no email for a person, call Email Finder with name + domain. Test.
- [ ] Cache: `contacts` rows for a company newer than 30 days are reused without calling providers. Test that second call makes 0 HTTP requests.
- [ ] Implement, PASS, commit.

### Task 6: Drafting

**Files:** `src/lib/drafts/draft.ts`, `src/lib/drafts/resume.ts`, tests.

**Produces:** `draftOutreach(input: {user: {fullName: string; resume: string}; contact: Contact; posting: Posting; company: {name: string; domain: string; about?: string}}): Promise<{subject: string; email: string; followups: [string, string, string]; text: string}>` — the first email must reference one specific fact about the company or role (from the posting text or company `about`), and the contact's role; `draftCoverLetter(resume, posting): Promise<string>`; `tailorResume(resume: string, posting: Posting): Promise<{text: string; pdf: Buffer}>` (PDF via `pdf-lib`, stored at `resumes/{user_id}/{match_id}.pdf` and attached to the first email).

- [ ] `tailorResume` test: an employer name or degree not in the original resume appearing in the output → the function rejects the draft and retries once, then falls back to the original resume (check by extracting capitalised org names / degree keywords from both).

- [ ] Tests (mocked model): email ≤ 120 words; each follow-up ≤ 60 words and adds something new (a project link, a specific result), never just "bumping this"; ends with the opt-out line from Global Constraints (appended in code, not trusted to the model); text ≤ 300 chars; subject non-empty.
- [ ] Implement, PASS, commit.

### Task 7: Daily pipeline cron

**Files:** `app/api/cron/pipeline/route.ts`, `src/lib/pipeline.ts`, test.

**Produces:** `runPipeline(): Promise<{postings: number; matches: number; contacts: number}>` = ingestAll → for each profile: filter + score new postings → for saved matches without contacts: getContactsForMatch → tailorResume + draftOutreach → queue `messages` row step=1 status='queued' with drafts (follow-up bodies stored on the match); companies get an `about` field from PDL Company Enrichment, cached 30 days.

- [ ] Route rejects requests without `Authorization: Bearer ${CRON_SECRET}` (test 401).
- [ ] Pipeline test with all adapters mocked: one user, two postings (one passes) → 1 match, 1 queued message.
- [ ] Implement, PASS, commit.

### Task 8: Gmail connect, send, replies

**Files:** `src/lib/gmail/{oauth,send,replies}.ts`, `src/lib/crypto.ts`, `app/api/gmail/callback/route.ts`, tests.

**Produces:** `sendEmail(userId, {to, subject, body, threadId?, attachment?: {filename: string; content: Buffer}}): Promise<{messageId: string; threadId: string}>`; `checkReplies(userId): Promise<{replied: string[]; optOuts: string[]; bounced: string[]}>` (by gmail_thread_id; bounces = messages from `mailer-daemon@`).
Scopes: `gmail.send`, `gmail.readonly`. Refresh tokens AES-256-GCM encrypted with `TOKEN_ENCRYPTION_KEY`.

- [ ] crypto round-trip test.
- [ ] Test: when Google returns `invalid_grant`, `sendEmail` throws `GmailAuthError` and sets `profiles.paused_reason = 'gmail_disconnected'`.
- [ ] Test `checkReplies` classification with fixture threads (reply, "not interested" reply, bounce).
- [ ] Implement, PASS, commit.

### Task 9: Daily sender

**Files:** `src/lib/sender/{caps,schedule,run}.ts`, `app/api/cron/send/route.ts` (cron hourly), tests.

**Produces:** `dailyCap(enabledAt: Date, now: Date, userMax: number): number` (formula in Global Constraints); `inSendWindow(now: Date, tz: string): boolean`; `runSender(now: Date): Promise<{sent: number; skipped: number; paused: string[]}>`.

- [ ] `dailyCap` tests: day 0 → 15; day 13 → 50; day 30 → 50; userMax 30 on day 30 → 30.
- [ ] `inSendWindow` tests: 09:30 America/New_York true; 11:30 false; invalid tz falls back to user tz.
- [ ] `runSender` tests (mocked Gmail + verifier, fixed clock):
  - skips users with autosend off, template not approved, or paused_reason set;
  - processes `checkReplies` first: replied contacts' queued messages → 'skipped'; opt-outs added to do_not_contact;
  - sends at most today's cap of step=1 emails (sent today counted from `messages.sent_at`);
  - follow-ups: step N+1 sent when step 1 is ≥ 4 / 9 / 16 days old, no reply, and N < sequence length; same thread; follow-ups don't count toward the cap; never a 5th email (test);
  - contact 2 starts 7 days after contact 1 and contact 3 seven days after contact 2, only while nobody at the company has replied; never a 4th contact (test); a reply from contact 1 cancels queued mail to contacts 2 and 3 (test);
  - email_status not `valid` → message 'skipped', never sent (Review Focus 2);
  - calling `runSender` twice in the same window sends nothing new (Review Focus 1);
  - same contact queued from two matches → one initial email, for the higher-scoring match (Review Focus 5);
  - bounce rate rule pauses the user with `paused_reason='high_bounce_rate'`.
- [ ] Implement, PASS, commit.

### Task 10: Screens

**Files:** `app/today/page.tsx`, `app/pipeline/page.tsx`, `app/settings/page.tsx`, components.

- [ ] Today: "Sent today" list (from messages), "Texts to send" with `sms:` links (number + drafted text), "Applications to submit" with cover letter copy button and Apply button opening `apply_url`, banner when paused (reason + fix button).
- [ ] Pipeline: Kanban by `matches.status`, drag to move; card shows company, title, score, contact, last message.
- [ ] Settings: connect Gmail, preview + approve template (sets template_approved), auto-send toggle (sets autosend_enabled_at on first enable), daily max slider 1–50, "Pause all" switch, do-not-contact list.
- [ ] Component tests for: auto-send toggle disabled until template approved and Gmail connected; Pause all sets paused_reason='user_paused'.
- [ ] Commit.

### Task 11: Deploy

**Files:** `vercel.json`, `README.md`, `.env.example`

- [ ] `vercel.json` crons: `/api/cron/pipeline` at `0 6 * * *`, `/api/cron/send` at `0 * * * *`.
- [ ] README: setup of Supabase, Google OAuth consent screen (testing mode, 100 test users), PDL + Hunter keys, and a pre-launch checklist: Google app verification + security assessment for `gmail.readonly`, written confirmation from PDL that showing data to FAIHR users is allowed.
- [ ] Full `npx vitest run` → all PASS; `next build` succeeds. Commit.

## Notes on spec deviations
- The design mentions "one job-search API" alongside ATS feeds; the MVP ships ATS feeds only (free, no licensing question). Add an aggregator in phase 2.

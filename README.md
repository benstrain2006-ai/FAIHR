# FAIHR

A job-search CRM that gets job seekers in front of real hiring managers. Every day it:

1. Pulls new postings from Greenhouse, Lever and Ashby job boards.
2. Filters and scores them against each user's resume and criteria with Claude.
3. Tailors the resume and writes a cover letter for each good match (never inventing facts).
4. Finds up to 3 hiring managers / recruiters per company (People Data Labs, Hunter.io fallback) and verifies their emails.
5. Emails them from the user's own Gmail: up to 4 emails per person (days 0, 4, 9, 16), the next person a week later, stopping the moment anyone at the company replies.
6. Drafts a text for each contact with a phone number; the user sends it with one tap from their own phone.
7. Drafts a LinkedIn message for each contact with a LinkedIn profile. The Chrome extension in `extension/` opens the profile and fills the message; the user presses Send.

Design: `docs/superpowers/specs/2026-12-04-faihr-mvp-design.md` · Plan: `docs/superpowers/plans/2026-12-04-faihr-mvp-plan.md`

## Safety limits (built in, not settings)

- Auto-send is off until the user connects Gmail, approves their email style, and turns it on.
- New first-emails per inbox: 15 on day one, ramping to a hard ceiling of 50/day by day 13.
- Only verified addresses are emailed. Opt-out replies go on a permanent do-not-contact list.
- Sending pauses itself if more than 3% of the past week's emails bounce, or if Gmail access is revoked.
- Texts are never sent by the app (TCPA / carrier A2P 10DLC rules). LinkedIn and job applications are never automated.

## Setup

1. `npm install`
2. Create a Supabase project. Run `supabase/migrations/0001_init.sql` in the SQL editor (or `supabase db push`). Enable the Google and email (magic link) auth providers, with redirect URL `${APP_URL}/auth/callback`.
3. Google Cloud: create an OAuth client (Web), enable the Gmail API, add scopes `gmail.send` and `gmail.readonly`, and the redirect URI `${APP_URL}/api/gmail/callback`. While the consent screen is in **Testing** mode, add up to 100 test users.
4. Get an API key for Claude. People Data Labs and Hunter.io keys are optional at first (both need a business email to sign up): without them FAIHR still finds, scores and prepares materials for jobs, but doesn't look up hiring managers or send outreach.
5. Copy `.env.example` to `.env.local` and fill it in. `npm run dev`.
6. Deploy to Vercel with the same env vars. `vercel.json` runs the pipeline daily at 06:00 UTC and, for now, the sender once a day at 16:00 UTC so it fits Vercel's free plan (fine while testing; one run sends only a sixth of the daily cap). Before real users, upgrade to Vercel Pro and change the send schedule back to `*/15 * * * *`, which spreads each user's daily cap over the 9-11am window in each contact's time zone.

To run the daily jobs by hand: `curl -H "Authorization: Bearer $CRON_SECRET" $APP_URL/api/cron/pipeline` (and `/api/cron/send`).

## Tests

`npm test` runs the unit tests, including the database security rules against an in-memory Postgres.

## Before a public launch

- **Google verification:** `gmail.readonly` is a restricted scope. Google must verify the app and it needs a yearly third-party security assessment (CASA) before more than 100 users can connect Gmail.
- **People Data Labs licence:** get written confirmation that your plan allows showing contact data to FAIHR's users, and caching lookups across users.
- **Job board list:** `src/lib/jobs/companies.json` is a starter list whose board names haven't been checked live. Run the pipeline once and remove any boards it logs as failing; add more companies.
- **Smoke test the database layer:** the Supabase queries in `src/lib/store/` are type-checked but were not run against a live project during development.
- Add billing (Stripe) and an email-volume plan per tier.

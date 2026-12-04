# FAIHR MVP design (draft)

## What it is and why
FAIHR is a CRM for job seekers. A user sets their criteria once. FAIHR finds matching postings, prepares each application, finds the hiring manager, drafts outreach, and tracks everything in one pipeline. It is a multi-user product that other job seekers sign up for.

## Goals
- Sign up, upload a resume, set criteria (titles, locations, remote, salary floor, seniority, must-have / deal-breaker keywords).
- Pull new postings daily and score each against the user's criteria and resume.
- For each match: a resume tailored by AI to the posting's keywords (to get past AI screening, without inventing anything), a cover letter, and a company-specific opening line for each hiring manager.
- Find the hiring manager (name, title, work email, phone) and draft an email and a text.
- Auto-send: once a user turns it on, FAIHR emails new hiring managers every day with no per-message approval (rules below). Applications still need the user's click to submit.
- A pipeline board: Saved > Applied > Contacted > Replied > Interview > Offer / Rejected, with follow-up reminders.

## Non-goals for the MVP
- Billing (add Stripe once people use it).
- Mobile app (responsive web only).
- Browser extension for autofill (phase 2).

## Anti-goals (a failure even if it "works")
- Getting a user's LinkedIn, Indeed or Gmail account suspended.
- Sending anything the user didn't turn on (auto-send is opt-in per user).
- Breaking a data provider's terms or US texting law.

## Constraints found
- **LinkedIn / Indeed:** automated applying and DMs break their terms. FAIHR doesn't automate them. LinkedIn messages are drafted for the user to paste.
- **Greenhouse / Lever / Ashby:** their public job feeds are free to read. Their "submit application" APIs need the employer's own key, so FAIHR can't submit for the user. FAIHR prefills everything and opens the application page, and the user clicks submit. (Phase 2: browser extension that autofills the form.)
- **Apollo:** terms forbid sharing its data or API with third parties, so one shared Apollo key can't serve all users. Phone numbers arrive later through a webhook and cost about 8 credits each.
- **Texting:** app-sent cold texts break the TCPA and carrier (A2P 10DLC) rules. FAIHR drafts the text and a "Send text" button opens the user's own Messages app with it filled in.
- **Gmail sending:** uses Google sign-in with the gmail.send permission. Google must verify the app before the public can use it (a few weeks). Until then, up to 100 test users.

## Approaches considered
1. **Web app on managed services (chosen).** Next.js + TypeScript on Vercel, Supabase for Postgres, sign-in and file storage, scheduled jobs for fetching postings, Claude API for matching and writing. Fastest to ship, cheap at low volume, scales fine for an MVP.
2. Separate backend (Python/FastAPI) + React front end. More flexible for scraping and data work later, but twice the setup for no MVP benefit.
3. No-code (Airtable + Zapier). Fast to try, but it can't be a product others sign up for.

## Design
- **Data:** users, profiles (resume, criteria), companies, postings, matches (score, reasons), applications (status, materials), contacts (hiring managers), messages (channel, draft, approved/sent), activities (timeline), reminders.
- **Job feed:** a daily job pulls postings from a list of Greenhouse / Lever / Ashby company boards (starting with a curated list of a few thousand companies) plus one job-search API. New postings are de-duplicated and scored for each user.
- **Matching:** hard filters first (location, remote, salary, deal-breakers), then Claude scores fit 0 to 100 against the resume with a short reason.
- **Contacts:** a pluggable "contact lookup". Benjamin chose a licensed data provider over Apollo. Primary: People Data Labs (Person Search + Enrichment APIs; emails and some phones; Pro plan from $98/mo, roughly $0.28 per record). Email fallback: Hunter.io. Confirm with PDL that their plan allows showing results to FAIHR's users before public launch. Finds the likely hiring manager by company + department + title, and caches results per company so users share lookup costs.
- **Outreach (decided 2026-12-04: autonomous, daily):**
  - Email auto-send is opt-in. The user approves their template and tone once, then a daily job sends from their Gmail every day in the recipient's morning.
  - Volume goal: about 10x what a person does by hand (typically ~5/day), so ~50 new hiring managers per user per day, plus follow-ups.
  - Guardrails: start at 15/day and ramp to 50/day over two weeks (inbox warm-up); hard ceiling 50 new/day per Gmail inbox; pause automatically if bounces pass 3% or spam complaints appear; verify every email address before sending; one contact per company per posting; a sequence of up to 4 emails per hiring manager (days 0, 4, 9, 16), up to 3 relevant people per company started a week apart, stop for the whole company on any reply; stop at once when the person replies; honour "not interested"/unsubscribe replies with a permanent do-not-contact list; real name and signature on every email; a "Pause all" switch and a daily log of what went out.
  - Phase 2 for more volume: let a user connect a second inbox, each with its own 50/day cap.
  - Why the cap: cold mail in volume from a personal Gmail gets flagged as spam and can get the account limited, which would hurt the user's job search.
  - Texts are NOT auto-sent. Automated texts to people who never opted in break carrier rules (A2P 10DLC) and some state laws, and get the number blocked. FAIHR drafts each text and the user sends it with one tap from their own phone.
- **Queue and board:** a "Today" view (what auto-sent, texts to tap, applications to submit) and a Kanban pipeline board.

## Left to the builder
- Exact screen layout, scoring prompt, curated company list, job-search API choice.

## Addendum (2026-12-04): LinkedIn browser extension
Approved by Benjamin: a Chrome extension that helps the user message hiring managers on LinkedIn without automating LinkedIn.
- FAIHR stores each contact's LinkedIn profile URL (from People Data Labs) and reuses the drafted short message (≤300 characters, fits a connection note).
- The extension lists today's LinkedIn drafts (one per person, best matches first, never people who opted out or companies that replied). **Open profile** opens the page; the user clicks Message or Connect → Add a note; **Fill** inserts the text; **the user presses Send**; **Sent it** marks it done.
- The extension never clicks buttons on LinkedIn, never sends, and never reads data from LinkedIn pages. It signs in with a per-user code created in Settings (only a hash is stored).
- Risk accepted: LinkedIn's terms forbid tools that automate activity; this design keeps every LinkedIn action in the user's hands, but LinkedIn can still restrict accounts that send many requests. Settings tells users to keep a human pace.

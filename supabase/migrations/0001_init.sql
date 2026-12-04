-- FAIHR initial schema. Per-user data is protected by row-level security.

create table profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  resume_text text,
  criteria jsonb not null default '{}'::jsonb,
  timezone text not null default 'America/New_York',
  autosend_enabled boolean not null default false,
  autosend_enabled_at timestamptz,
  autosend_disabled_at timestamptz,
  template_approved boolean not null default false,
  daily_max int not null default 50 check (daily_max between 1 and 50),
  sequence_length int not null default 4 check (sequence_length between 1 and 4),
  paused_reason text,
  created_at timestamptz not null default now()
);

create table companies (
  id bigint generated always as identity primary key,
  name text not null,
  domain text unique,
  ats text,
  board_token text,
  about text,
  about_fetched_at timestamptz
);

create table postings (
  id bigint generated always as identity primary key,
  company_id bigint not null references companies(id) on delete cascade,
  external_id text not null,
  title text not null,
  location text,
  remote boolean not null default false,
  salary_min int,
  salary_max int,
  description text,
  apply_url text not null,
  posted_at timestamptz,
  first_seen_at timestamptz not null default now(),
  unique (company_id, external_id)
);

create table matches (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  posting_id bigint not null references postings(id) on delete cascade,
  score int not null check (score between 0 and 100),
  reasons text,
  status text not null default 'saved'
    check (status in ('saved','applied','contacted','replied','interview','offer','rejected')),
  cover_letter text,
  tailored_resume_text text,
  tailored_resume_path text,
  created_at timestamptz not null default now(),
  unique (user_id, posting_id)
);

create table contacts (
  id bigint generated always as identity primary key,
  company_id bigint not null references companies(id) on delete cascade,
  full_name text not null,
  title text,
  email text,
  email_status text,
  phone text,
  linkedin_url text,
  location text,
  source text,
  department text,
  rank int not null default 1,
  fetched_at timestamptz not null default now()
);

create table messages (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  contact_id bigint not null references contacts(id) on delete cascade,
  match_id bigint not null references matches(id) on delete cascade,
  step int not null check (step between 1 and 4),
  channel text not null default 'email' check (channel in ('email','text')),
  subject text,
  body text,
  status text not null default 'queued'
    check (status in ('queued','sending','sent','bounced','replied','skipped')),
  skip_reason text,
  gmail_message_id text,
  gmail_thread_id text,
  not_before timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, contact_id, step)
);

create table outreach_drafts (
  match_id bigint not null references matches(id) on delete cascade,
  contact_id bigint not null references contacts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null,
  email text not null,
  followups jsonb not null,
  text_message text not null,
  texted_at timestamptz,
  linkedin_sent_at timestamptz,
  primary key (match_id, contact_id)
);

-- Browser-extension sign-in: we keep only a SHA-256 hash of each token.
create table extension_tokens (
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table extension_tokens enable row level security;

create table do_not_contact (
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, email)
);

create table gmail_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token_enc text not null,
  email text not null
);

create index on messages (user_id, status);
create index on postings (first_seen_at);
create index on contacts (company_id);
-- One row per real person per company, so every user's duplicate checks see the same contact id.
create unique index contacts_company_email on contacts (company_id, lower(email)) where email is not null;

-- Which (company, department) lookups have been done, and which contacts they found. Drives the 30-day cache.
create table contact_lookups (
  company_id bigint not null references companies(id) on delete cascade,
  department text not null default '',
  contact_ids bigint[] not null default '{}',
  fetched_at timestamptz not null default now(),
  primary key (company_id, department)
);

-- People who asked any FAIHR user to stop. Checked by every user's sender. Service role only.
create table global_do_not_contact (
  email text primary key,
  created_at timestamptz not null default now()
);

-- Row-level security
alter table profiles enable row level security;
alter table matches enable row level security;
alter table messages enable row level security;
alter table outreach_drafts enable row level security;
alter table do_not_contact enable row level security;
alter table gmail_tokens enable row level security;
alter table companies enable row level security;
alter table postings enable row level security;
alter table contacts enable row level security;
alter table contact_lookups enable row level security;
alter table global_do_not_contact enable row level security;

create policy own_profile on profiles for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_matches on matches for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_messages on messages for select to authenticated using (user_id = auth.uid());
create policy own_drafts on outreach_drafts for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_dnc on do_not_contact for select to authenticated using (user_id = auth.uid());
-- gmail_tokens: users can see their own row's email; the encrypted token column is never granted to them.
create policy own_gmail on gmail_tokens for select to authenticated using (user_id = auth.uid());
grant select (user_id, email) on gmail_tokens to authenticated;

create policy read_companies on companies for select to authenticated using (true);
create policy read_postings on postings for select to authenticated using (true);
create policy read_own_contacts on contacts for select to authenticated
  using (exists (select 1 from outreach_drafts d where d.contact_id = contacts.id and d.user_id = auth.uid()));

-- Users read their data; the server (service role) does almost all writes, so safety settings
-- like the ramp-up start date and template approval can't be changed from the browser.
grant select on companies, postings, contacts, profiles, matches, messages, outreach_drafts, do_not_contact to authenticated;
grant insert (user_id, full_name) on profiles to authenticated;
grant update (full_name, resume_text, criteria, timezone, daily_max, sequence_length) on profiles to authenticated;
grant update (status) on matches to authenticated;
grant update (texted_at, linkedin_sent_at) on outreach_drafts to authenticated;

-- Resume storage: private bucket, each user can only touch their own folder.
insert into storage.buckets (id, name, public) values ('resumes', 'resumes', false) on conflict do nothing;
create policy own_resumes on storage.objects for all to authenticated
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

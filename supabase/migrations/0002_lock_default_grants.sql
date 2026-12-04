-- Supabase projects can grant ALL on new public tables to anon and authenticated by default.
-- That would override the column-level grants in 0001 (e.g. users editing their own
-- auto-send ramp or reading encrypted Gmail tokens). Reset to exactly what 0001 intends.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- The server uses the service role for nearly all writes.
grant usage on schema public to service_role, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

grant select (user_id, email) on gmail_tokens to authenticated;
grant select on companies, postings, contacts, profiles, matches, messages, outreach_drafts, do_not_contact to authenticated;
grant insert (user_id, full_name) on profiles to authenticated;
grant update (full_name, resume_text, criteria, timezone, daily_max, sequence_length) on profiles to authenticated;
grant update (status) on matches to authenticated;
grant update (texted_at, linkedin_sent_at) on outreach_drafts to authenticated;

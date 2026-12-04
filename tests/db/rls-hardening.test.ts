import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb, asUser } from "./helpers";

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
let db: PGlite;
let ids: { company: number; posting: number; contactA: number; contactOther: number; matchA: number; matchB: number };

beforeAll(async () => {
  db = await freshDb();
  await db.exec(`insert into auth.users(id) values ('${A}'), ('${B}');`);
  await db.exec(`insert into profiles(user_id, full_name) values ('${A}','Ann'), ('${B}','Bob');`);
  const c = (await db.query<{ id: number }>(`insert into companies(name, domain) values ('Acme','acme.com') returning id`)).rows[0].id;
  const p = (await db.query<{ id: number }>(`insert into postings(company_id, external_id, title, apply_url) values (${c}, 'x', 'Eng', 'u') returning id`)).rows[0].id;
  const k1 = (await db.query<{ id: number }>(`insert into contacts(company_id, full_name, email) values (${c}, 'Maya', 'maya@acme.com') returning id`)).rows[0].id;
  const k2 = (await db.query<{ id: number }>(`insert into contacts(company_id, full_name, email) values (${c}, 'Other', 'other@acme.com') returning id`)).rows[0].id;
  const mA = (await db.query<{ id: number }>(`insert into matches(user_id, posting_id, score) values ('${A}', ${p}, 80) returning id`)).rows[0].id;
  const mB = (await db.query<{ id: number }>(`insert into matches(user_id, posting_id, score) values ('${B}', ${p}, 80) returning id`)).rows[0].id;
  await db.exec(`insert into outreach_drafts(match_id, contact_id, user_id, subject, email, followups, text_message) values (${mA}, ${k1}, '${A}', 's', 'e', '[]', 't')`);
  ids = { company: c, posting: p, contactA: k1, contactOther: k2, matchA: mA, matchB: mB };
});

describe("hardened row-level security", () => {
  it("users cannot write messages (only the server sends)", async () => {
    await expect(asUser(db, A, () => db.query(`insert into messages(user_id, contact_id, match_id, step) values ('${A}', ${ids.contactA}, ${ids.matchB}, 1)`))).rejects.toThrow();
  });

  it("users only see contacts they have drafts for", async () => {
    const r = await asUser(db, A, () => db.query<{ email: string }>("select email from contacts"));
    expect(r.rows.map((x) => x.email)).toEqual(["maya@acme.com"]);
  });

  it("users cannot skip the ramp-up or self-approve", async () => {
    await expect(asUser(db, A, () => db.query(`update profiles set autosend_enabled_at = now() - interval '90 days' where user_id = '${A}'`))).rejects.toThrow();
    await expect(asUser(db, A, () => db.query(`update profiles set template_approved = true where user_id = '${A}'`))).rejects.toThrow();
    await expect(asUser(db, A, () => db.query(`update profiles set autosend_enabled = true where user_id = '${A}'`))).rejects.toThrow();
  });

  it("users can still edit their criteria and limits", async () => {
    await asUser(db, A, () => db.query(`update profiles set criteria = '{"titles":["x"]}', daily_max = 20, sequence_length = 3 where user_id = '${A}'`));
    const r = await db.query<{ daily_max: number }>(`select daily_max from profiles where user_id = '${A}'`);
    expect(r.rows[0].daily_max).toBe(20);
  });

  it("users can move their own match status but not rescore it", async () => {
    await asUser(db, A, () => db.query(`update matches set status = 'interview' where id = ${ids.matchA}`));
    await expect(asUser(db, A, () => db.query(`update matches set score = 100 where id = ${ids.matchA}`))).rejects.toThrow();
  });

  it("users cannot remove people from their do-not-contact list", async () => {
    await db.exec(`insert into do_not_contact(user_id, email) values ('${A}', 'x@y.com')`);
    await expect(asUser(db, A, () => db.query(`delete from do_not_contact where user_id = '${A}'`))).rejects.toThrow();
  });

  it("contacts are unique per company and email, case-insensitively", async () => {
    await expect(db.query(`insert into contacts(company_id, full_name, email) values (${ids.company}, 'Maya Again', 'MAYA@acme.com')`)).rejects.toThrow(/unique|duplicate/i);
  });

  it("the global opt-out list is invisible to users", async () => {
    await db.exec(`insert into global_do_not_contact(email) values ('a@b.com')`);
    await expect(asUser(db, A, () => db.query("select * from global_do_not_contact"))).rejects.toThrow();
  });
});

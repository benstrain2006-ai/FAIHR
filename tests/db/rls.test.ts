import { describe, it, expect, beforeAll } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb, asUser } from "./helpers";

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
let db: PGlite;
let contactId: number;

beforeAll(async () => {
  db = await freshDb();
  await db.exec(`insert into auth.users(id) values ('${A}'), ('${B}');`);
  await db.exec(`insert into profiles(user_id, full_name) values ('${A}','Ann'), ('${B}','Bob');`);
  const c = await db.query<{ id: number }>(`insert into companies(name, domain, ats, board_token) values ('Acme','acme.com','greenhouse','acme') returning id`);
  const p = await db.query<{ id: number }>(`insert into postings(company_id, external_id, title, apply_url) values (${c.rows[0].id}, 'x1', 'Engineer', 'https://x') returning id`);
  const k = await db.query<{ id: number }>(`insert into contacts(company_id, full_name, email) values (${c.rows[0].id}, 'Hiring Mgr', 'hm@acme.com') returning id`);
  contactId = k.rows[0].id;
  for (const u of [A, B]) {
    const m = await db.query<{ id: number }>(`insert into matches(user_id, posting_id, score, status) values ('${u}', ${p.rows[0].id}, 80, 'saved') returning id`);
    await db.exec(`insert into messages(user_id, contact_id, match_id, step, channel, status) values ('${u}', ${contactId}, ${m.rows[0].id}, 1, 'email', 'queued')`);
  }
});

describe("row-level security", () => {
  it("user A sees only their own matches", async () => {
    const rows = await asUser(db, A, () => db.query<{ user_id: string }>("select user_id from matches"));
    expect(rows.rows.map((r) => r.user_id)).toEqual([A]);
  });

  it("user A sees only their own messages", async () => {
    const rows = await asUser(db, A, () => db.query<{ user_id: string }>("select user_id from messages"));
    expect(rows.rows.map((r) => r.user_id)).toEqual([A]);
  });

  it("user A cannot read user B's profile", async () => {
    const rows = await asUser(db, A, () => db.query("select * from profiles where user_id = $1", [B]));
    expect(rows.rows).toHaveLength(0);
  });

  it("authenticated users can read shared postings but not write them", async () => {
    const rows = await asUser(db, A, () => db.query("select * from postings"));
    expect(rows.rows).toHaveLength(1);
    await expect(asUser(db, A, () => db.query(`insert into companies(name, domain) values ('Evil','evil.com')`))).rejects.toThrow();
  });

  it("the same (user, contact, step) cannot be queued twice", async () => {
    const m = await db.query<{ id: number }>(`select id from matches where user_id = '${A}'`);
    await expect(
      db.query(`insert into messages(user_id, contact_id, match_id, step, channel, status) values ('${A}', ${contactId}, ${m.rows[0].id}, 1, 'email', 'queued')`),
    ).rejects.toThrow(/unique|duplicate/i);
  });

  it("daily_max must be between 1 and 50", async () => {
    await expect(db.query(`update profiles set daily_max = 51 where user_id = '${A}'`)).rejects.toThrow();
  });
});

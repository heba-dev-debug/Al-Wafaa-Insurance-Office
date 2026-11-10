// 7.3: overview_stats() — the manager's numbers, counted in the database, only what RLS shows.

import assert from "node:assert/strict";
import { before, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, ids;

const stats = (who) => as(db, who, (tx) => one(tx, "select public.overview_stats()"));

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
    ids.driving = await one(tx, "insert into public.license_types (name, kind) values ('رخصة سواقة', 'personal') returning id");
  });
  await as(db, office, async (tx) => {
    const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ('عميل', true) returning id");
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, '+970599777000', true)", [c]);
    const add = (number, days, status = "active") =>
      tx.query(
        `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium, status)
         values ($1, $2, $3, $4, public.today_hebron() - 300, public.today_hebron() + $5::int, 0, $6)`,
        [number, c, ids.health, ids.company, days, status],
      );
    await add("P-1", 1); // within 2, 7, 30
    await add("P-2", 5); // within 7, 30
    await add("P-3", 20); // within 30
    await add("P-4", 200); // active, far
    await add("P-5", -3); // expired, not renewed
    await add("P-6", 10, "awaiting_renewal");
    await tx.query(
      "select public.save_license($1::jsonb)",
      [JSON.stringify({ kind: "personal", customer_id: c, type_id: ids.driving, expires_on: new Date(Date.now() + 4 * 864e5).toISOString().slice(0, 10) })],
    );
  });
  await one(db, "select public.generate_reminders(public.today_hebron())");
});

test("documents by state and by how soon", async () => {
  const s = await stats(owner);
  assert.equal(s.customers, 1);
  assert.equal(s.policies.active, 4);
  assert.equal(s.policies.expired, 1);
  assert.equal(s.policies.awaiting_renewal, 1);
  assert.equal(s.policies.within_2, 1);
  assert.equal(s.policies.within_7, 2);
  assert.equal(s.policies.within_30, 3);
  assert.equal(s.licenses.within_7, 1);
});

test("follow-up and messages waiting", async () => {
  const s = await stats(owner);
  assert.ok(s.followup.due_today >= 2, JSON.stringify(s.followup));
  assert.ok(s.messages.ready >= 1);
});

test("followup sees the policy numbers too; no money is ever in them", async () => {
  const s = await stats(followup);
  assert.equal(s.policies.active, 4);
  assert.equal(JSON.stringify(s).includes("amount"), false);
});

test("not signed in: refused", async () => {
  await assert.rejects(stats("anon"), /permission denied/);
});

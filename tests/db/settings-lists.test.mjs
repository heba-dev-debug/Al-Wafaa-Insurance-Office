// 4.10: the lists in settings are stopped, never deleted; referral sources can be stopped too.

import assert from "node:assert/strict";
import { before, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office;

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
});

test("a referral source starts active, and settings can stop it and start it again", async () => {
  const id = await as(db, owner, (tx) => one(tx, "insert into public.referral_sources (name) values ('إعلان فيسبوك') returning id"));
  assert.equal(await one(db, "select is_active from public.referral_sources where id = $1", [id]), true);
  await as(db, owner, (tx) => tx.query("update public.referral_sources set is_active = false where id = $1", [id]));
  assert.equal(await one(db, "select is_active from public.referral_sources where id = $1", [id]), false);
  await as(db, owner, (tx) => tx.query("update public.referral_sources set is_active = true where id = $1", [id]));
  assert.equal(await one(db, "select is_active from public.referral_sources where id = $1", [id]), true);
});

test("without settings nothing changes (RLS), and nothing is ever deleted", async () => {
  const id = await as(db, owner, (tx) => one(tx, "insert into public.insurance_companies (name) values ('ترست') returning id"));
  const n = await as(db, office, (tx) => tx.query("update public.insurance_companies set is_active = false where id = $1", [id]).then((r) => r.affectedRows));
  assert.equal(n, 0);
  await assert.rejects(as(db, owner, (tx) => tx.query("delete from public.insurance_companies where id = $1", [id])));
});

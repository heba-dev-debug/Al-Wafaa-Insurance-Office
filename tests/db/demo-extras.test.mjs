// The demo site's made-up policies, receivables and payments (scripts/demo-extras.sql).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { before, test } from "node:test";

import { addStaff, freshDb, one } from "./harness.mjs";

const SQL = readFileSync(join(import.meta.dirname, "..", "..", "scripts", "demo-extras.sql"), "utf8");
const TAG = "بيانات تجريبية (dev:sample)";
let db;

before(async () => {
  db = await freshDb();
  await addStaff(db, { role: "owner" });
  for (let i = 0; i < 40; i++) {
    const c = await one(db, "insert into public.customers (full_name, notes) values ($1, $2) returning id", [`عميل تجريبي ${i}`, TAG]);
    await db.query("insert into public.vehicles (customer_id, plate, make, model, year) values ($1, $2, 'Kia', 'Rio', 2015)", [c, `1-${String(1000 + i)}-11`]);
    if (i % 4 === 0) await db.query("insert into public.properties (customer_id, kind, area) values ($1, 'house', 'رام الله')", [c]);
  }
});

test("adds policies, receivables and balanced payments", async () => {
  await db.exec(SQL);
  const policies = await one(db, "select count(*)::int from public.policies");
  const receivables = await one(db, "select count(*)::int from public.receivables");
  const payments = await one(db, "select count(*)::int from public.payments");
  assert.ok(policies >= 45, `policies ${policies}`);
  assert.ok(receivables > 10, `receivables ${receivables}`);
  assert.ok(payments > 3, `payments ${payments}`);
  const over = await one(db, "select count(*)::int from public.receivable_balances where remaining < 0");
  assert.equal(over, 0);
  const unallocated = await one(db, "select count(*)::int from public.payments p where not exists (select 1 from public.payment_allocations a where a.payment_id = p.id)");
  assert.equal(unallocated, 0);
});

test("a second run adds nothing", async () => {
  const before = await one(db, "select count(*)::int from public.payments");
  await db.exec(SQL);
  assert.equal(await one(db, "select count(*)::int from public.payments"), before);
});

test("refuses a database with real customers", async () => {
  const other = await freshDb();
  await addStaff(other, { role: "owner" });
  await other.query("insert into public.customers (full_name) values ('عميل حقيقي')");
  await assert.rejects(other.exec(SQL), /not sample data/);
});

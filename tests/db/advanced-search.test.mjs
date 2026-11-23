// 7.2: advanced_policies() and advanced_payments() — several criteria together, RLS deciding.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, ids;

const pol = (who, p) => as(db, who, (tx) => one(tx, "select public.advanced_policies($1::jsonb)", [JSON.stringify(p)]));
const pay = (who, p) => as(db, who, (tx) => one(tx, "select public.advanced_payments($1::jsonb)", [JSON.stringify(p)]));
const numbers = (r) => r.rows.map((x) => x.number).sort();

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.takaful = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.trust = await one(tx, "insert into public.insurance_companies (name) values ('ترست') returning id");
    ids.car = await one(tx, "insert into public.insurance_types (name, subject) values ('سيارة', 'vehicle') returning id");
    ids.home = await one(tx, "insert into public.insurance_types (name, subject) values ('منزل', 'none') returning id");
    ids.source = await one(tx, "insert into public.referral_sources (name) values ('إعلان') returning id");
    ids.ledger = await one(tx, "insert into public.ledgers (kind, number) values ('receipts', 7) returning id");
  });
  await as(db, office, async (tx) => {
    const c1 = await one(tx, "insert into public.customers (full_name, referral_source_id) values ('أحمد عودة', $1) returning id", [ids.source]);
    const c2 = await one(tx, "insert into public.customers (full_name) values ('رنا سعيد') returning id");
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, '+970599333444', true)", [c1]);
    const v = await one(tx, "insert into public.vehicles (customer_id, plate) values ($1, '7-4521-95') returning id", [c1]);
    const create = (p) => one(tx, "select public.create_policy($1::jsonb)", [JSON.stringify(p)]);
    ids.c1 = c1;
    await create({ customer_id: c1, type_id: ids.car, company_id: ids.takaful, vehicle_id: v, number: "TK-2026-1", starts_on: "2026-01-01", expires_on: "2027-01-01", premium: "2600" });
    await create({ customer_id: c1, type_id: ids.home, company_id: ids.trust, number: "TR-2026-2", starts_on: "2026-03-01", expires_on: "2027-03-01", premium: "800" });
    await create({ customer_id: c2, type_id: ids.home, company_id: ids.takaful, number: "TK-2026-3", starts_on: "2026-06-01", expires_on: "2027-06-01", premium: "450" });
    const rec = await one(tx, "select r.id from public.receivables r join public.policies p on p.id = r.policy_id where p.number = 'TK-2026-1'");
    const res = await one(
      tx,
      "select public.record_payment(p_customer => $1, p_amount => 600, p_currency => 'ILS', p_method => 'cash', p_allocations => $2::jsonb, p_paper_ref => $3::jsonb)",
      [c1, JSON.stringify([{ receivable_id: rec, amount: "600" }]), JSON.stringify({ ledger_id: ids.ledger, page: 32, receipt_no: "4418" })],
    );
    ids.payment = res.payment_id;
  });
});

describe("policies and customers", () => {
  test("a name in another spelling, with a company: only both together", async () => {
    assert.deepEqual(numbers(await pol(office, { name: "احمد عوده" })), ["TK-2026-1", "TR-2026-2"]);
    assert.deepEqual(numbers(await pol(office, { name: "احمد عوده", company: ids.trust })), ["TR-2026-2"]);
  });

  test("phone, customer number, plate, policy number", async () => {
    assert.deepEqual(numbers(await pol(office, { phone: "0599333444" })), ["TK-2026-1", "TR-2026-2"]);
    assert.deepEqual(numbers(await pol(office, { plate: "452195" })), ["TK-2026-1"]);
    assert.deepEqual(numbers(await pol(office, { policy_number: "tk 2026 3" })), ["TK-2026-3"]);
  });

  test("type, dates, premium range, source", async () => {
    assert.deepEqual(numbers(await pol(office, { type: ids.home })), ["TK-2026-3", "TR-2026-2"]);
    assert.deepEqual(numbers(await pol(office, { starts_from: "2026-02-01", starts_to: "2026-12-31" })), ["TK-2026-3", "TR-2026-2"]);
    assert.deepEqual(numbers(await pol(office, { premium_min: "500", premium_max: "1000" })), ["TR-2026-2"]);
    assert.deepEqual(numbers(await pol(office, { source: ids.source })), ["TK-2026-1", "TR-2026-2"]);
  });

  test("nothing given: everything, a page at a time", async () => {
    const r = await pol(office, { size: 2 });
    assert.equal(r.total, 3);
    assert.equal(r.rows.length, 2);
  });
});

describe("payments", () => {
  test("by receipt, amount range, date and customer; totals as text", async () => {
    const r = await pay(office, { receipt: "٤٤١٨" });
    assert.equal(r.total, 1);
    assert.equal(r.rows[0].ledger_number, 7);
    assert.equal(r.rows[0].ledger_page, 32);
    assert.deepEqual(r.totals, { ILS: "600.00" });
    assert.equal((await pay(office, { amount_min: "700" })).total, 0);
    assert.equal((await pay(office, { customer: "عوده", method: "cash" })).total, 1);
    // By the words of the name, the father's name skipped or not; the words in order.
    assert.equal((await pay(office, { customer: "احمد  عوده" })).total, 1);
    assert.equal((await pay(office, { customer: "عوده احمد" })).total, 0);
  });

  test("followup has no finance: no payments", async () => {
    assert.equal((await pay(followup, {})).total, 0);
  });
});

describe("staff options", () => {
  test("every active staff member's name, for any signed-in staff", async () => {
    const names = await as(db, followup, (tx) => tx.query("select name from public.staff_options()").then((r) => r.rows.length));
    assert.equal(names, 3);
    await assert.rejects(as(db, "anon", (tx) => tx.query("select * from public.staff_options()")), /permission denied/);
  });
});

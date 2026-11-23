// 4.3 on its plan: customer_documents() and customer_timeline() — the customer's documents
// (expired first, no renewed or cancelled ones, no old expired ones), and the last events, with
// RLS deciding: followup sees no payments.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, office, followup, cust, ids;

const docs = (who) => as(db, who, (tx) => one(tx, "select public.customer_documents($1)", [cust]));
const timeline = (who) => as(db, who, (tx) => one(tx, "select public.customer_timeline($1)", [cust]));

before(async () => {
  db = await freshDb();
  const owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
  });
  cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('نور خليل') returning id"));
  let n = 0;
  const policy = (startsAgo, expiresIn) =>
    as(db, office, (tx) =>
      one(
        tx,
        `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium)
         values ($1, $2, $3, $4, public.today_hebron() - $5::int, public.today_hebron() + $6::int, 0) returning id`,
        [`CF-${++n}`, cust, ids.health, ids.company, startsAgo, expiresIn],
      ),
    );
  ids.live = await policy(100, 200);
  ids.expired = await policy(380, -15);
  ids.old = await policy(900, -500);

  await as(db, office, (tx) => tx.query("insert into public.receivables (customer_id, description, amount, due_on) values ($1, 'قسط', '500.00', public.today_hebron())", [cust]));
  await as(db, office, (tx) =>
    tx.query("select public.record_payment(p_customer => $1, p_amount => '200.00', p_currency => 'ILS', p_method => 'cash', p_paid_at => $2)", [
      cust,
      new Date(Date.now() + 10_000).toISOString(),
    ]),
  );
});

describe("customer_documents", () => {
  test("in force and recently expired, expired first; not the one that expired long ago", async () => {
    const d = await docs(office);
    assert.deepEqual(
      d.map((x) => x.id),
      [ids.expired, ids.live],
    );
    assert.equal(d[0].days_left, -15);
    assert.equal(d[1].title, "تأمين صحي");
  });
});

describe("customer_timeline", () => {
  test("the payment and the new policies, newest first, the amount as text", async () => {
    const t = await timeline(office);
    const pay = t.find((e) => e.kind === "payment");
    assert.equal(pay.amount, "200.00");
    assert.equal(pay.reversed, false);
    // The line opens the payment: it carries the payment's id.
    assert.equal(pay.detail, await one(db, "select id::text from public.payments where number = $1", [pay.ref]));
    assert.equal(t.filter((e) => e.kind === "policy_new").length, 3);
    const times = t.map((e) => Date.parse(e.at));
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
  });

  test("RLS decides: followup sees no payments", async () => {
    const t = await timeline(followup);
    assert.equal(t.filter((e) => e.kind === "payment").length, 0);
  });
});

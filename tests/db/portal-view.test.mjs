// 9.2: what portal_open() gives the portal — the customer's own documents (in force or waiting,
// an expired one within a year, expired first), what they still owe, and their payments without
// the reversed ones. Nothing of another customer, and nothing sensitive.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, office, corrector, cust, other, view;

const open = (token) => asService(db, (tx) => one(tx, "select public.portal_open($1)", [token]));

before(async () => {
  db = await freshDb();
  const owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  corrector = await addStaff(db, { role: "office", extra: ["finance_correct"] });
  let ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
  });
  const mk = async (name) =>
    as(db, office, async (tx) => {
      const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent, notes) values ($1, true, 'ملاحظة إدارية سرية') returning id", [name]);
      await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [c, `+9705920${Math.floor(10000 + Math.random() * 89999)}`]);
      return c;
    });
  cust = await mk("ليلى حسن");
  other = await mk("عميل تاني");

  let n = 0;
  const policy = (c, startsAgo, expiresIn, status = "active") =>
    as(db, office, (tx) =>
      one(
        tx,
        `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium, status)
         values ($1, $2, $3, $4, public.today_hebron() - $5::int, public.today_hebron() + $6::int, 0, $7) returning id`,
        [`PV-${++n}`, c, ids.health, ids.company, startsAgo, expiresIn, status],
      ),
    );
  ids.live = await policy(cust, 300, 65);
  ids.soon = await policy(cust, 360, 5);
  ids.expired = await policy(cust, 400, -20);
  ids.old = await policy(cust, 900, -500);
  ids.draft = await policy(cust, 100, 200, "draft");
  ids.others = await policy(other, 100, 200);

  await as(db, office, (tx) => tx.query("insert into public.receivables (customer_id, description, amount, due_on) values ($1, 'قسط', '1000.00', public.today_hebron())", [cust]));
  const pay = (amount, s) =>
    as(db, office, (tx) =>
      one(tx, "select public.record_payment(p_customer => $1, p_amount => $2, p_currency => 'ILS', p_method => 'cash', p_paid_at => $3)", [
        cust,
        amount,
        new Date(Date.now() + s * 1000).toISOString(),
      ]),
    );
  await pay("300.00", 10);
  const wrong = (await pay("200.00", 20)).payment_id;
  await as(db, corrector, (tx) => tx.query("select public.reverse_payment($1, 'انسجلت غلط')", [wrong]));

  const sent = await as(db, office, (tx) => one(tx, "select public.send_portal_link($1)", [cust]));
  view = await open(sent.token);
  ids.view = view;
  Object.assign(globalThis, { ids });
});

describe("the portal view", () => {
  test("the documents: in force, waiting, and expired within a year; expired first, then the soonest", () => {
    const { ids } = globalThis;
    assert.deepEqual(
      view.documents.map((d) => d.id),
      [ids.expired, ids.soon, ids.live],
    );
    assert.equal(view.documents[0].days_left, -20);
    assert.equal(view.documents[1].title, "تأمين صحي");
  });

  test("what's left to pay, as text, and the payments without the reversed one", () => {
    assert.deepEqual(view.remaining, [{ currency: "ILS", amount: "700.00" }]);
    assert.equal(view.payments.length, 1);
    assert.equal(view.payments[0].amount, "300.00");
  });

  test("nothing of another customer and nothing sensitive", () => {
    const text = JSON.stringify(view);
    assert.ok(!text.includes(globalThis.ids.others));
    assert.ok(!text.includes("ملاحظة"));
    assert.ok(!text.includes("+9705920"));
    assert.equal(view.first_name, "ليلى");
  });

  test("no debt and no payments: empty lists, not nulls", async () => {
    const sent = await as(db, office, (tx) => one(tx, "select public.send_portal_link($1)", [other]));
    const v = await open(sent.token);
    assert.ok(Array.isArray(v.documents));
    assert.deepEqual(v.remaining, []);
    assert.deepEqual(v.payments, []);
  });
});

// 5.1-5.3: what the money screens read. Amounts come back as text (D-15).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, office, followup, cust, other, overdue, partial, paidOff, future;

before(async () => {
  db = await freshDb();
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  const add = (name) => as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ($1) returning id", [name]));
  cust = await add("محمد عودة");
  other = await add("ليلى حمدان");
  const rec = (c, amount, due) =>
    as(db, office, (tx) =>
      one(tx, "insert into public.receivables (customer_id, description, amount, due_on) values ($1, 'قسط', $2, $3) returning id", [
        c,
        amount,
        due,
      ]),
    );
  overdue = await rec(cust, "2600.00", "2026-01-10");
  partial = await rec(other, "1000.00", "2099-01-01");
  paidOff = await rec(other, "50.00", "2099-02-01");
  future = await rec(cust, "300.00", "2099-03-01");
  const pay = (c, amount, allocations) =>
    as(db, office, (tx) =>
      one(
        tx,
        "select public.record_payment(p_customer => $1, p_amount => $2, p_currency => 'ILS', p_method => 'cash', p_allocations => $3)",
        [c, amount, JSON.stringify(allocations)],
      ),
    );
  await pay(other, "250.00", [{ receivable_id: partial, amount: "200.00" }, { receivable_id: paidOff, amount: "50.00" }]);
  await pay(cust, "1400.00", [{ receivable_id: overdue, amount: "1400.00" }]);
});

const list = (args, who = office) =>
  as(db, who, async (tx) => {
    const names = Object.keys(args);
    const { rows } = await tx.query(
      `select * from public.receivable_list(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")})`,
      Object.values(args),
    );
    return rows;
  });

describe("receivable_list", () => {
  test("open ones by default, oldest due first, amounts as text", async () => {
    const rows = await list({});
    assert.deepEqual(
      rows.map((r) => r.id),
      [overdue, partial, future],
    );
    assert.equal(rows[0].remaining, "1200.00");
    assert.equal(rows[0].status, "overdue");
    assert.equal(rows[0].total, 3);
    assert.equal(typeof rows[0].amount, "string");
  });

  test("filters and sorting", async () => {
    assert.deepEqual((await list({ p_filter: "paid" })).map((r) => r.id), [paidOff]);
    assert.deepEqual((await list({ p_filter: "partial" })).map((r) => r.id), [partial]);
    assert.deepEqual((await list({ p_filter: "unpaid" })).map((r) => r.id), [future]);
    assert.equal((await list({ p_filter: "all" })).length, 4);
    assert.equal((await list({ p_sort: "remaining" }))[0].id, overdue);
  });

  test("search by receivable number, customer number or name", async () => {
    const number = await one(db, "select number from public.receivables where id = $1", [partial]);
    assert.deepEqual((await list({ p_q: number })).map((r) => r.id), [partial]);
    assert.deepEqual((await list({ p_q: number.replace("R-", "").replace(/^0+/, "") })).map((r) => r.id), [partial]);
    assert.deepEqual((await list({ p_q: "عوده" })).map((r) => r.id), [overdue, future]);
  });

  test("followup sees nothing", async () => {
    assert.equal((await list({}, followup)).length, 0);
  });
});

describe("finance_stats", () => {
  test("open, overdue, due this week, and collected this month", async () => {
    const s = await as(db, office, (tx) => one(tx, "select row_to_json(s) from public.finance_stats() s"));
    assert.equal(s.currency, "ILS");
    assert.equal(s.open_total, "2300.00"); // 1200 + 800 + 300
    assert.equal(s.open_count, 3);
    assert.equal(s.overdue_total, "1200.00");
    assert.equal(s.overdue_customers, 1);
    assert.equal(s.collected_month, "1650.00");
    assert.equal(s.payments_today, 2);
  });
});

describe("payment form and receipt", () => {
  test("a customer's open receivables, oldest due first", async () => {
    const { rows } = await as(db, office, (tx) => tx.query("select * from public.customer_open_receivables($1)", [cust]));
    assert.deepEqual(
      rows.map((r) => [r.id, r.remaining]),
      [
        [overdue, "1200.00"],
        [future, "300.00"],
      ],
    );
  });

  test("payment_detail has the splits, who received it, and what's left", async () => {
    const pid = await one(db, "select id from public.payments where customer_id = $1", [other]);
    const d = await as(db, office, (tx) => one(tx, "select public.payment_detail($1)", [pid]));
    assert.equal(d.amount, "250.00");
    assert.equal(d.customer.name, "ليلى حمدان");
    assert.equal(d.received_by, `Test ${office.username}`);
    assert.equal(d.allocations.length, 2);
    assert.equal(d.customer_remaining, "800.00");
    assert.equal(d.reversal, null);
    // When it was typed in and by whom, apart from when it was paid.
    assert.equal(d.entered_by, `Test ${office.username}`);
    assert.ok(Date.parse(d.entered_at) > 0);
    assert.equal(await as(db, followup, (tx) => one(tx, "select public.payment_detail($1)", [pid])), null);
  });

  test("receivable_detail: the debt, its notes word for word, who added it, and the payments on it", async () => {
    const NOTES = ["اتفقنا يدفع أول الشهر", "حكى مع أخوه"].join("\n");
    const id = await as(db, office, (tx) =>
      one(
        tx,
        "insert into public.receivables (customer_id, description, amount, due_on, notes) values ($1, 'فرق تأمين', '75.50', '2099-05-01', $2) returning id",
        [other, NOTES],
      ),
    );
    const d = await as(db, office, (tx) => one(tx, "select public.receivable_detail($1)", [id]));
    assert.equal(d.number.startsWith("R-"), true);
    assert.equal(d.description, "فرق تأمين");
    assert.equal(d.amount, "75.50");
    assert.equal(d.remaining, "75.50");
    assert.equal(d.notes, NOTES);
    assert.equal(d.created_by, `Test ${office.username}`);
    assert.equal(d.customer.name, "ليلى حمدان");
    assert.equal(d.from_import, false);
    assert.deepEqual(d.payments, []);

    const p = await as(db, office, (tx) => one(tx, "select public.receivable_detail($1)", [partial]));
    assert.equal(p.paid, "200.00");
    assert.equal(p.remaining, "800.00");
    assert.equal(p.payments.length, 1);
    assert.equal(p.payments[0].amount, "200.00");
    assert.equal(p.payments[0].reversed, false);

    assert.equal(await as(db, followup, (tx) => one(tx, "select public.receivable_detail($1)", [id])), null);
  });

  test("the customer's timeline shows each debt with its id, so it opens", async () => {
    const t = await as(db, office, (tx) => one(tx, "select public.customer_timeline($1)", [other]));
    const debts = t.filter((e) => e.kind === "receivable");
    assert.ok(debts.some((e) => e.detail === partial && e.amount === "1000.00"));
    const hidden = await as(db, followup, (tx) => one(tx, "select public.customer_timeline($1)", [other]));
    assert.equal(hidden.filter((e) => e.kind === "receivable").length, 0);
  });
});

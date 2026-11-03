// 5.8: the customer statement. The tests from DATABASE.md: the last balance equals
// customer_balances, a reversed payment shows but doesn't count, and lines at the same minute
// keep their order.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, office, corrector, followup, cust, first, second, p1, p2;

const statement = (args = {}, who = office) =>
  as(db, who, async (tx) => {
    const all = { p_customer: cust, ...args };
    const names = Object.keys(all);
    const { rows } = await tx.query(
      `select * from public.customer_statement(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")})`,
      Object.values(all),
    );
    return rows;
  });

before(async () => {
  db = await freshDb();
  office = await addStaff(db, { role: "office" });
  corrector = await addStaff(db, { role: "office", extra: ["finance_correct"] });
  followup = await addStaff(db, { role: "followup" });
  cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('صاحب الكشف') returning id"));
  const rec = (amount, due) =>
    as(db, office, (tx) =>
      one(tx, "insert into public.receivables (customer_id, description, amount, due_on) values ($1, 'قسط', $2, $3) returning id", [
        cust,
        amount,
        due,
      ]),
    );
  first = await rec("2600.00", "2026-01-10");
  second = await rec("400.00", "2026-02-10");
  const pay = (amount, paidAt, extra = "") =>
    as(db, office, (tx) =>
      one(
        tx,
        `select public.record_payment(p_customer => $1, p_amount => $2, p_currency => 'ILS', p_method => 'cash', p_paid_at => $3 ${extra})`,
        [cust, amount, paidAt],
      ),
    );
  // After the receivables (record_payment allows a few minutes ahead): two payments at the same
  // moment, one more that gets reversed, and a last one beyond what's owed, kept as credit.
  const soon = (s) => new Date(Date.now() + s * 1000).toISOString();
  const sameMoment = soon(30);
  p1 = (await pay("1400.00", sameMoment)).payment_id;
  await pay("100.00", sameMoment);
  p2 = (await pay("700.00", soon(40))).payment_id;
  await as(db, corrector, (tx) => tx.query("select public.reverse_payment($1, 'انسجلت مرتين')", [p2]));
  await pay("1550.00", soon(120), ", p_as_credit => true");
});

describe("customer_statement", () => {
  test("every line, oldest first, with the balance after each", async () => {
    const rows = await statement();
    assert.deepEqual(
      rows.map((r) => [r.kind, r.debit ?? r.credit, r.balance_after]),
      [
        ["receivable", "2600.00", "2600.00"],
        ["receivable", "400.00", "3000.00"],
        ["payment", "1400.00", "1600.00"],
        ["payment", "100.00", "1500.00"],
        ["reversed_payment", "700.00", null],
        ["reversal", null, "1500.00"],
        ["payment", "1550.00", "-50.00"],
      ],
    );
    assert.equal(rows[0].total, 7);
    assert.equal(rows[5].reason, "انسجلت مرتين");
    assert.equal(rows[5].staff_name, `Test ${corrector.username}`);
    assert.equal(rows[2].staff_name, `Test ${office.username}`);
  });

  test("the last balance equals customer_balances (remaining minus credit)", async () => {
    const rows = await statement();
    const b = await one(db, "select (remaining - credit)::text from public.customer_balances where customer_id = $1", [cust]);
    assert.equal(rows.at(-1).balance_after, b);
  });

  test("filters keep the true balance on each line", async () => {
    const payments = await statement({ p_kind: "payments" });
    assert.deepEqual(
      payments.map((r) => r.balance_after),
      ["1600.00", "1500.00", null, "-50.00"],
    );
    const corrections = await statement({ p_kind: "corrections" });
    assert.deepEqual(
      corrections.map((r) => r.kind),
      ["reversed_payment", "reversal"],
    );
    assert.equal((await statement({ p_kind: "receivables" })).length, 2);
    assert.equal((await statement({ p_method: "transfer" })).length, 0);
    assert.equal((await statement({ p_from: "2099-01-01" })).length, 0);
  });

  test("a payment shows which receivables it went to", async () => {
    const rows = await statement({ p_kind: "payments" });
    const numbers = await one(db, "select string_agg(number, '، ' order by due_on) from public.receivables where id = any($1)", [[first, second]]);
    assert.equal(rows[0].allocations, numbers.split("، ")[0]);
    assert.ok(rows[0].payment_id === p1);
  });

  test("followup sees nothing", async () => {
    assert.equal((await statement({}, followup)).length, 0);
  });
});

describe("customer_statement_totals", () => {
  test("due, paid, remaining, credit and counts", async () => {
    const t = await as(db, office, (tx) => one(tx, "select row_to_json(t) from public.customer_statement_totals($1) t", [cust]));
    assert.deepEqual(
      [t.due, t.paid, t.remaining, t.credit, t.balance, t.payments, t.reversals],
      ["3000.00", "3000.00", "0.00", "50.00", "-50.00", 3, 1],
    );
  });
});

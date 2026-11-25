// 1.7: receivables, payments, splits and reversals (D-15). The money tests from DATABASE.md.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, corrector, followup, custA, custB;

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  corrector = await addStaff(db, { role: "office", extra: ["finance_correct"] });
  followup = await addStaff(db, { role: "followup" });
  const add = (name) => as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ($1) returning id", [name]));
  custA = await add("زبون الفلوس");
  custB = await add("زبون ثاني");
});

const addReceivable = (customer, amount, { currency = "ILS", dueOn = "2026-01-15", who = office } = {}) =>
  as(db, who, (tx) =>
    one(
      tx,
      "insert into public.receivables (customer_id, description, amount, currency, due_on) values ($1, 'قسط تأمين', $2, $3, $4) returning id",
      [customer, amount, currency, dueOn],
    ),
  );

// record_payment with named arguments; returns its jsonb summary.
const pay = (who, args) =>
  as(db, who, async (tx) => {
    const names = Object.keys(args);
    const sql = `select public.record_payment(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")}) as r`;
    return one(tx, sql, Object.values(args).map((v) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v)));
  });

const balance = (id) => one(db, "select row_to_json(b) from public.receivable_balances b where id = $1", [id]);

describe("receivables", () => {
  test("numbered R-00001 onwards, and nothing paid yet", async () => {
    const id = await addReceivable(custA, "100.00");
    const b = await balance(id);
    assert.match(b.number, /^R-\d{5,}$/);
    assert.equal(b.paid, 0);
    assert.equal(b.status, "overdue");
  });

  test("amount and currency never change; archiving needs a reason", async () => {
    const id = await addReceivable(custA, "50.00");
    await assert.rejects(
      asService(db, (tx) => tx.query("update public.receivables set amount = 60 where id = $1", [id])),
      /invalid_input/,
    );
    await as(db, office, (tx) => tx.query("select public.archive_record('public.receivables', $1, 'انكتبت غلط')", [id]));
  });

  test("zero or negative amounts are refused", async () => {
    await assert.rejects(addReceivable(custA, "0"), /check constraint/);
    await assert.rejects(addReceivable(custA, "-5"), /check constraint/);
  });
});

describe("record_payment", () => {
  test("700 on 2,600 with 1,400 already paid leaves exactly 500", async () => {
    const id = await addReceivable(custB, "2600.00");
    await pay(office, { p_customer: custB, p_amount: "1400.00", p_currency: "ILS", p_method: "cash" });
    const r = await pay(office, { p_customer: custB, p_amount: "700.00", p_currency: "ILS", p_method: "cash" });
    assert.equal(r.remaining_before, "1200.00");
    assert.equal(r.remaining_after, "500.00");
    assert.match(r.number, /^P-\d{5,}$/);
    assert.equal((await balance(id)).remaining, 500);
    assert.equal((await balance(id)).status, "overdue");
  });

  test("the preview shows the same summary and saves nothing", async () => {
    const cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('معاينة') returning id"));
    await addReceivable(cust, "300.00");
    const r = await pay(office, { p_customer: cust, p_amount: "120.50", p_currency: "ILS", p_method: "cash", p_preview: true });
    assert.equal(r.payment_id, null);
    assert.equal(r.remaining_after, "179.50");
    assert.equal(await one(db, "select count(*)::int from public.payments where customer_id = $1", [cust]), 0);
  });

  test("oldest due first, across receivables", async () => {
    const cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('توزيع') returning id"));
    const older = await addReceivable(cust, "100.00", { dueOn: "2026-01-01" });
    const newer = await addReceivable(cust, "100.00", { dueOn: "2026-03-01" });
    const r = await pay(office, { p_customer: cust, p_amount: "150.00", p_currency: "ILS", p_method: "transfer" });
    assert.equal(r.allocations.length, 2);
    assert.equal((await balance(older)).status, "paid");
    assert.equal((await balance(newer)).remaining, 50);
  });

  test("more than what is left is overpayment, unless kept as credit", async () => {
    const cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('رصيد') returning id"));
    await addReceivable(cust, "100.00");
    await assert.rejects(pay(office, { p_customer: cust, p_amount: "150.00", p_currency: "ILS", p_method: "cash" }), /overpayment/);
    const r = await pay(office, { p_customer: cust, p_amount: "150.00", p_currency: "ILS", p_method: "cash", p_as_credit: true });
    assert.equal(r.credit, "50.00");
    const cb = await one(db, "select row_to_json(c) from public.customer_balances c where customer_id = $1", [cust]);
    assert.deepEqual([cb.remaining, cb.credit], [0, 50]);
  });

  test("zero, negative, three decimals, future date or another currency are refused", async () => {
    await addReceivable(custA, "900.00");
    const base = { p_customer: custA, p_currency: "ILS", p_method: "cash" };
    await assert.rejects(pay(office, { ...base, p_amount: "0" }), /invalid_input/);
    await assert.rejects(pay(office, { ...base, p_amount: "-10" }), /invalid_input/);
    await assert.rejects(pay(office, { ...base, p_amount: "10.005" }), /invalid_input/);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    await assert.rejects(pay(office, { ...base, p_amount: "10", p_paid_at: tomorrow }), /future_date/);
    const rid = await addReceivable(custA, "40.00");
    await assert.rejects(
      pay(office, { ...base, p_currency: "USD", p_amount: "10", p_allocations: [{ receivable_id: rid, amount: "10" }] }),
      /currency_mismatch/,
    );
  });

  test("explicit splits must add up to the payment and stay within each receivable", async () => {
    const cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('تقسيم') returning id"));
    const r1 = await addReceivable(cust, "100.00");
    const r2 = await addReceivable(cust, "100.00");
    const base = { p_customer: cust, p_currency: "ILS", p_method: "cash" };
    await assert.rejects(pay(office, { ...base, p_amount: "50", p_allocations: [{ receivable_id: r1, amount: "40" }] }), /invalid_input/);
    await assert.rejects(pay(office, { ...base, p_amount: "120", p_allocations: [{ receivable_id: r1, amount: "120" }] }), /overpayment/);
    await assert.rejects(
      pay(office, { ...base, p_amount: "20", p_allocations: [{ receivable_id: r1, amount: "10" }, { receivable_id: r1, amount: "10" }] }),
      /invalid_input/,
    );
    const otherCustomers = await addReceivable(custB, "30.00");
    await assert.rejects(
      pay(office, { ...base, p_amount: "30", p_allocations: [{ receivable_id: otherCustomers, amount: "30" }] }),
      /not_found/,
    );
    await pay(office, { ...base, p_amount: "70", p_allocations: [{ receivable_id: r1, amount: "30" }, { receivable_id: r2, amount: "40" }] });
    assert.equal((await balance(r1)).remaining, 70);
    assert.equal((await balance(r2)).remaining, 60);
  });

  test("a payment from someone else needs their name", async () => {
    const cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('دافع') returning id"));
    await addReceivable(cust, "100.00");
    const base = { p_customer: cust, p_amount: "10", p_currency: "ILS", p_method: "cash" };
    await assert.rejects(pay(office, { ...base, p_payer: { kind: "other" } }), /invalid_input/);
    const r = await pay(office, { ...base, p_payer: { kind: "other", name: "أخوه", relation: "أخ", phone: "+970599000001" } });
    const p = await one(db, "select row_to_json(p) from public.payments p where id = $1", [r.payment_id]);
    assert.deepEqual([p.payer_kind, p.payer_name, p.received_by], ["other", "أخوه", office.staffId]);
  });

  test("followup can't record payments or see any money", async () => {
    await assert.rejects(pay(followup, { p_customer: custA, p_amount: "10", p_currency: "ILS", p_method: "cash" }), /forbidden/);
    for (const table of ["receivables", "payments", "payment_allocations", "payment_reversals", "receivable_balances", "customer_balances"]) {
      assert.equal(await as(db, followup, (tx) => one(tx, `select count(*)::int from public.${table}`)), 0, table);
    }
    await assert.rejects(addReceivable(custA, "10.00", { who: followup }), /row-level security/);
  });

  test("nobody inserts payments by hand, not even through the API", async () => {
    await assert.rejects(
      as(db, owner, (tx) =>
        tx.query("insert into public.payments (customer_id, amount, currency, method, received_by) values ($1, 1, 'ILS', 'cash', $2)", [
          custA,
          owner.staffId,
        ]),
      ),
      /permission denied/,
    );
  });
});

describe("payments never change", () => {
  test("update and delete are refused, even for the database owner with plain SQL", async () => {
    const pid = await one(db, "select id from public.payments limit 1");
    await assert.rejects(db.query("update public.payments set amount = 1 where id = $1", [pid]), /not allowed/);
    await assert.rejects(db.query("delete from public.payments where id = $1", [pid]), /not allowed/);
    await assert.rejects(db.query("update public.payment_allocations set amount = 1 where payment_id = $1", [pid]), /not allowed/);
    await assert.rejects(db.query("delete from public.payment_allocations where payment_id = $1", [pid]), /not allowed/);
  });

  test("even with plain SQL, a payment that isn't split is refused at commit", async () => {
    await assert.rejects(
      db.query("insert into public.payments (customer_id, amount, currency, method, received_by) values ($1, 10, 'ILS', 'cash', $2)", [
        custA,
        office.staffId,
      ]),
      /invalid_input/,
    );
  });
});

describe("reverse_payment", () => {
  test("gives back the remaining, keeps the payment, and only once", async () => {
    const cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('تصحيح') returning id"));
    const rid = await addReceivable(cust, "500.00");
    const p = await pay(office, { p_customer: cust, p_amount: "200.00", p_currency: "ILS", p_method: "cash" });
    await assert.rejects(as(db, office, (tx) => tx.query("select public.reverse_payment($1, 'غلط')", [p.payment_id])), /forbidden/);
    await assert.rejects(as(db, corrector, (tx) => tx.query("select public.reverse_payment($1, '')", [p.payment_id])), /invalid_input/);
    await as(db, corrector, (tx) => tx.query("select public.reverse_payment($1, 'انسجلت على الزبون الغلط')", [p.payment_id]));
    assert.equal((await balance(rid)).remaining, 500);
    assert.equal(await one(db, "select count(*)::int from public.payments where id = $1", [p.payment_id]), 1);
    await assert.rejects(
      as(db, corrector, (tx) => tx.query("select public.reverse_payment($1, 'مرة ثانية')", [p.payment_id])),
      /already_reversed/,
    );
    const log = await one(db, "select reason from public.audit_log where table_name = 'payment_reversals' order by id desc limit 1");
    assert.equal(log, "انسجلت على الزبون الغلط");
  });

  test("a correction with the right payment, in one step", async () => {
    const cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('بديل') returning id"));
    const rid = await addReceivable(cust, "300.00");
    const wrong = await pay(office, { p_customer: cust, p_amount: "300.00", p_currency: "ILS", p_method: "cash" });
    const right = await pay(corrector, {
      p_customer: cust,
      p_amount: "250.00",
      p_currency: "ILS",
      p_method: "cash",
      p_replaces: wrong.payment_id,
      p_replace_reason: "المبلغ انكتب غلط",
    });
    assert.equal(right.remaining_before, "0.00");
    assert.equal(right.remaining_after, "50.00");
    assert.equal((await balance(rid)).remaining, 50);
    const replaced = await one(db, "select replaces_payment_id from public.payments where id = $1", [right.payment_id]);
    assert.equal(replaced, wrong.payment_id);
  });

  test("a receivable with payments that count can't be archived", async () => {
    const cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('أرشفة') returning id"));
    const rid = await addReceivable(cust, "80.00");
    await pay(office, { p_customer: cust, p_amount: "80.00", p_currency: "ILS", p_method: "cash" });
    await assert.rejects(
      as(db, office, (tx) => tx.query("select public.archive_record('public.receivables', $1, 'سبب')", [rid])),
      /invalid_input/,
    );
  });
});

describe("random totals", () => {
  test("1,000 random payments and reversals: every balance adds up exactly", async () => {
    const toReverse = [];
    await asService(db, async (tx) => {
      const customers = [];
      for (let i = 0; i < 20; i++) {
        customers.push(await one(tx, "insert into public.customers (full_name) values ($1) returning id", [`عشوائي ${i}`]));
      }
      for (const c of customers) {
        for (let k = 0; k < 5; k++) {
          const cents = 1000 + Math.floor(Math.random() * 500000);
          await tx.query(
            "insert into public.receivables (customer_id, description, amount, due_on) values ($1, 'عشوائي', $2::numeric / 100, '2026-06-01')",
            [c, cents],
          );
        }
      }
      for (let i = 0; i < 1000; i++) {
        const c = customers[Math.floor(Math.random() * customers.length)];
        const left = await one(tx, "select remaining::text from public.customer_balances where customer_id = $1 and currency = 'ILS'", [c]);
        const leftCents = Math.round(Number(left) * 100);
        const asCredit = leftCents === 0 || Math.random() < 0.05;
        const cents = asCredit ? 1 + Math.floor(Math.random() * 5000) : 1 + Math.floor(Math.random() * leftCents);
        const r = await one(
          tx,
          `select public.record_payment(p_customer => $1, p_amount => $2::numeric / 100, p_currency => 'ILS', p_method => 'cash',
             p_as_credit => $3, p_received_by => $4)`,
          [c, cents, asCredit, office.staffId],
        );
        if (Math.random() < 0.1) toReverse.push(r.payment_id);
      }
    });
    for (const id of toReverse) {
      await as(db, corrector, (tx) => tx.query("select public.reverse_payment($1, 'عشوائي')", [id]));
    }

    const check = await one(
      db,
      `select row_to_json(t) from (
         select
           (select sum(remaining) from public.customer_balances) as by_view,
           (select sum(amount) from public.receivables where archived_at is null)
             - (select coalesce(sum(a.amount), 0) from public.payment_allocations a
                join public.receivables r on r.id = a.receivable_id and r.archived_at is null
                where not exists (select 1 from public.payment_reversals v where v.payment_id = a.payment_id)) as by_hand,
           (select count(*) from public.receivable_balances where remaining < 0) as negative
       ) t`,
    );
    assert.equal(check.by_view, check.by_hand);
    assert.equal(check.negative, 0);
  });
});

describe("a debt added by hand («إضافة دين»)", () => {
  test("a customer who paid everything owes again: the new debt is open and the balance goes up", async () => {
    const cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('زبون خالص') returning id"));
    const first = await addReceivable(cust, "300.00");
    await pay(office, { p_customer: cust, p_amount: "300.00", p_currency: "ILS", p_method: "cash" });
    const bal = () => one(db, "select remaining::text from public.customer_balances where customer_id = $1 and currency = 'ILS'", [cust]);
    assert.equal(await bal(), "0.00");
    assert.equal((await balance(first)).status, "paid");

    const debt = await as(db, office, (tx) =>
      one(
        tx,
        "insert into public.receivables (customer_id, description, amount, currency, due_on, notes) values ($1, 'فرق تأمين', '450.00', 'ILS', '2026-11-25', 'بالإيد') returning id",
        [cust],
      ),
    );
    assert.equal(await bal(), "450.00");
    const b = await balance(debt);
    assert.notEqual(b.status, "paid");
    assert.equal(Number(b.paid), 0);
    // Saved with who added it, and in the audit log.
    const row = await one(db, "select row_to_json(r) from public.receivables r where id = $1", [debt]);
    assert.equal(row.created_by, office.staffId);
    assert.equal(await one(db, "select count(*)::int from public.audit_log where table_name = 'receivables' and record_id = $1", [debt]), 1);
  });
});

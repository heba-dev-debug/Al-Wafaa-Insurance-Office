// 5.5: the day's cashbox and closing it (D-39). From DATABASE.md: close_cashbox computes the
// expected amount right, and can't be done twice for the same day.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, office, other, owner, corrector, followup, cust, today, yesterday;

const pay = (who, amount, { currency = "ILS", method = "cash", paidAt = null } = {}) =>
  as(db, who, (tx) =>
    one(
      tx,
      `select public.record_payment(p_customer => $1, p_amount => $2, p_currency => $3, p_method => $4,
         p_paid_at => $5, p_as_credit => true)`,
      [cust, amount, currency, method, paidAt],
    ),
  );

const cashbox = (who, date = null, staff = null) =>
  as(db, who, (tx) => one(tx, "select public.cashbox($1, $2)", [date, staff]));

const close = (who, date, counted, note = null) =>
  as(db, who, (tx) => one(tx, "select public.close_cashbox($1, $2, $3)", [date, JSON.stringify(counted), note]));

const lines = (box, staffId) =>
  box.staff.find((s) => s.staff_id === staffId).lines.map((l) => [l.method, l.currency, l.amount, l.count]);

before(async () => {
  db = await freshDb();
  office = await addStaff(db, { role: "office" });
  other = await addStaff(db, { role: "office" });
  owner = await addStaff(db, { role: "owner" });
  corrector = await addStaff(db, { role: "office", extra: ["finance_correct"] });
  followup = await addStaff(db, { role: "followup" });
  today = await one(db, "select public.today_hebron()::text");
  yesterday = await one(db, "select (public.today_hebron() - 1)::text");
  const noonYesterday = await one(db, "select ((public.today_hebron() - 1) + time '12:00') at time zone 'Asia/Hebron'");
  cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('عميل الصندوق') returning id"));

  // office: today 1000 + 250 cash ILS, 300 cheque ILS, 100 cash USD, and 400 cash that gets reversed.
  // Yesterday 500 cash. other: today 70 cash.
  await pay(office, "1000.00");
  await pay(office, "250.00");
  await pay(office, "300.00", { method: "cheque" });
  await pay(office, "100.00", { currency: "USD" });
  const wrong = (await pay(office, "400.00")).payment_id;
  await as(db, corrector, (tx) => tx.query("select public.reverse_payment($1, 'انسجلت غلط')", [wrong]));
  await pay(office, "500.00", { paidAt: noonYesterday });
  await pay(other, "70.00");
});

describe("cashbox", () => {
  test("what each staff member received today, by method and currency, without reversed payments", async () => {
    const box = await cashbox(office);
    assert.equal(box.date, today);
    assert.equal(box.is_owner, false);
    assert.deepEqual(box.staff.map((s) => s.staff_id), [office.staffId]);
    assert.deepEqual(lines(box, office.staffId), [
      ["cash", "ILS", "1250.00", 2],
      ["cash", "USD", "100.00", 1],
      ["cheque", "ILS", "300.00", 1],
    ]);
    assert.equal(box.staff[0].reversed, 1);
    assert.equal(box.staff[0].closing, null);
  });

  test("another day is its own", async () => {
    const box = await cashbox(office, yesterday);
    assert.deepEqual(lines(box, office.staffId), [["cash", "ILS", "500.00", 1]]);
  });

  test("staff see only their own; the manager sees everyone who received", async () => {
    await assert.rejects(cashbox(office, null, other.staffId), /forbidden/);
    const box = await cashbox(owner);
    assert.equal(box.is_owner, true);
    const ids = box.staff.map((s) => s.staff_id);
    assert.equal(ids[0], owner.staffId); // the manager first
    assert.ok(ids.includes(office.staffId) && ids.includes(other.staffId));
    assert.deepEqual(lines(await cashbox(owner, null, other.staffId), other.staffId), [["cash", "ILS", "70.00", 1]]);
  });

  test("followup has no cashbox, and a day that hasn't come has none", async () => {
    await assert.rejects(cashbox(followup), /forbidden/);
    const tomorrow = await one(db, "select (public.today_hebron() + 1)::text");
    await assert.rejects(cashbox(office, tomorrow), /future_date/);
  });
});

describe("close_cashbox", () => {
  test("every method received needs a count", async () => {
    await assert.rejects(close(office, today, { cash: { ILS: "1250" } }), /invalid_input/);
  });

  test("counts are zero or more with two decimals at most, in known methods and currencies", async () => {
    const full = { cash: { ILS: "1250", USD: "100" }, cheque: { ILS: "300" } };
    await assert.rejects(close(office, today, { ...full, cash: { ILS: "-1", USD: "100" } }), /invalid_input/);
    await assert.rejects(close(office, today, { ...full, cash: { ILS: "1.005", USD: "100" } }), /invalid_input/);
    await assert.rejects(close(office, today, { ...full, cash: { ILS: "abc", USD: "100" } }), /invalid_input/);
    await assert.rejects(close(office, today, { ...full, bitcoin: { ILS: "1" } }), /invalid_input/);
    await assert.rejects(close(office, today, { ...full, cash: { ILS: "1250", EUR: "1", USD: "100" } }), /invalid_input/);
  });

  test("the server computes expected and the difference, and saves them once", async () => {
    const c = await close(office, today, { cash: { ILS: "1200", USD: "100.00" }, cheque: { ILS: "300" }, card: { ILS: "20" } }, " ناقص 50 ");
    assert.deepEqual(c.expected, { cash: { ILS: "1250.00", USD: "100.00" }, cheque: { ILS: "300.00" } });
    assert.deepEqual(c.counted, { cash: { ILS: "1200.00", USD: "100.00" }, cheque: { ILS: "300.00" }, card: { ILS: "20.00" } });
    assert.deepEqual(c.difference, { cash: { ILS: "-50.00", USD: "0.00" }, cheque: { ILS: "0.00" }, card: { ILS: "20.00" } });
    assert.equal(c.note, "ناقص 50");

    const box = await cashbox(office);
    assert.equal(box.staff[0].closing.id, c.id);
    assert.equal(box.staff[0].closing.changed_since, false);
  });

  test("it can't be closed twice for the same day", async () => {
    await assert.rejects(close(office, today, { cash: { ILS: "1250", USD: "100" }, cheque: { ILS: "300" } }), /already_closed/);
  });

  test("a closing never changes, even for the manager or the secret key", async () => {
    await assert.rejects(db.query("update public.cash_closings set note = 'x'"), /never|changed|forbid/i);
    await assert.rejects(db.query("delete from public.cash_closings"), /delete|archive|forbid/i);
    await assert.rejects(
      as(db, office, (tx) => tx.query("insert into public.cash_closings (staff_id, date, expected, counted, difference) values ($1, $2, '{}', '{}', '{}')", [office.staffId, yesterday])),
      /permission denied/,
    );
  });

  test("a payment after closing shows as a change, and the closing stays as it was", async () => {
    await pay(office, "10.00");
    const box = await cashbox(office);
    assert.equal(box.staff[0].closing.changed_since, true);
    assert.deepEqual(box.staff[0].closing.expected, { cash: { ILS: "1250.00", USD: "100.00" }, cheque: { ILS: "300.00" } });
    assert.deepEqual(lines(box, office.staffId)[0], ["cash", "ILS", "1260.00", 3]);
  });

  test("a day with nothing received closes with zeros; a future day can't", async () => {
    const c = await close(other, yesterday, {});
    assert.deepEqual(c.expected, {});
    assert.deepEqual(c.difference, {});
    const tomorrow = await one(db, "select (public.today_hebron() + 1)::text");
    await assert.rejects(close(other, tomorrow, {}), /future_date/);
    await assert.rejects(close(followup, today, {}), /forbidden/);
  });

  test("each staff member sees their own closings; the manager sees all", async () => {
    const mine = await as(db, other, (tx) => tx.query("select staff_id from public.cash_closings"));
    assert.deepEqual(mine.rows.map((r) => r.staff_id), [other.staffId]);
    const all = await as(db, owner, (tx) => tx.query("select staff_id from public.cash_closings"));
    assert.equal(all.rows.length, 2);
  });

  test("the closing lands in the audit log", async () => {
    const n = await one(db, "select count(*)::int from public.audit_log where table_name = 'cash_closings'");
    assert.equal(n, 2);
  });
});

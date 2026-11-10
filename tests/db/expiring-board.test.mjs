// 7.4: expiring_board() and its numbers — soon, expired, unconfirmed, needs a call, renewed.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, ids;

const board = (filter, days = 30) =>
  as(db, office, (tx) => tx.query("select * from public.expiring_board($1, $2, 1, 50)", [filter, days]).then((r) => r.rows));
const names = (rows) => rows.map((r) => r.customer_name).sort();

let n = 0;
async function policy(name, days, { consent = true } = {}) {
  return as(db, office, async (tx) => {
    const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ($1, $2) returning id", [name, consent]);
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [c, `+97059${String(9000000 + ++n)}`]);
    return one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium)
       values ($1, $2, $3, $4, public.today_hebron() - 300, public.today_hebron() + $5::int, 0) returning id`,
      [`HL-${++n}`, c, ids.health, ids.company, days],
    );
  });
}
const taskOf = (policyId) => one(db, "select id from public.follow_up_tasks where subject_id = $1", [policyId]);

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
  });
  ids.soon = await policy("قريب", 3);
  ids.far = await policy("بعيد", 25);
  ids.out = await policy("برا الشهر", 60);
  ids.expired = await policy("منتهي", -4);
  ids.unconfirmed = await policy("ما أكّد", 1);
  ids.confirmed = await policy("أكّد", 2);
  ids.renewOld = await policy("جدّد", 5);
  await one(db, "select public.generate_reminders(public.today_hebron())");
  // A message sent to «ما أكّد» and «أكّد»; «أكّد» answered by link.
  for (const [p, answer] of [[ids.unconfirmed, null], [ids.confirmed, "received"]]) {
    const task = await taskOf(p);
    const s = await as(db, office, (tx) => one(tx, "select public.start_whatsapp($1, 'message')", [task]));
    await as(db, office, (tx) => one(tx, "select public.mark_whatsapp_sent($1)", [s.attempt_id]));
    if (answer) await asService(db, (tx) => one(tx, "select public.confirm_by_token($1, $2)", [s.token, answer]));
  }
  // «جدّد» renewed today.
  await as(db, office, (tx) =>
    one(tx, "select public.renew_policy($1, $2::jsonb)", [
      ids.renewOld,
      JSON.stringify({ type_id: ids.health, company_id: ids.company, number: `HL-NEW-${++n}`, starts_on: "2030-01-01", expires_on: "2031-01-01", premium: "0" }),
    ]),
  );
});

describe("the lists", () => {
  test("soon: live, within the window", async () => {
    assert.deepEqual(names(await board("soon", 30)), names([{ customer_name: "قريب" }, { customer_name: "بعيد" }, { customer_name: "ما أكّد" }, { customer_name: "أكّد" }]));
    assert.deepEqual(names(await board("soon", 7)), ["أكّد", "ما أكّد", "قريب"].sort());
  });

  test("expired and not renewed", async () => {
    assert.deepEqual(names(await board("expired")), ["منتهي"]);
  });

  test("unconfirmed: sent, no answer", async () => {
    assert.deepEqual(names(await board("unconfirmed")), ["ما أكّد"]);
    const confirmed = (await board("soon")).find((r) => r.customer_name === "أكّد");
    assert.equal(confirmed.answer, "received");
  });

  test("renewed recently: the old document with its new end", async () => {
    const [r] = await board("renewed");
    assert.equal(r.customer_name, "جدّد");
    assert.equal(new Date(r.new_expires_on).toISOString().slice(0, 10), "2031-01-01");
    assert.ok(r.renewed_on);
  });

  test("needs a call: open follow-ups due today", async () => {
    const rows = await board("needs_call");
    assert.ok(rows.length >= 3);
    assert.equal(rows.some((r) => r.customer_name === "جدّد"), false, "a renewed one's follow-up is closed");
  });
});

describe("the numbers and rights", () => {
  test("each list's total", async () => {
    const s = await as(db, office, (tx) => tx.query("select * from public.expiring_board_stats(30)").then((r) => r.rows[0]));
    assert.equal(Number(s.soon), 4);
    assert.equal(Number(s.expired), 1);
    assert.equal(Number(s.unconfirmed), 1);
    assert.equal(Number(s.renewed), 1);
  });

  test("not signed in: refused", async () => {
    await assert.rejects(as(db, "anon", (tx) => tx.query("select * from public.expiring_board('soon', 30, 1, 50)")), /permission denied/);
  });
});

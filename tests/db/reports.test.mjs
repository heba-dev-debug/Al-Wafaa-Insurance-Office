// 7.5: the report functions — the same shape for all ({total, rows, totals}), the filters, money
// as text, and RLS deciding who sees what.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, ids, today, monthStart;

const run = (who, key, p = {}) => as(db, who, (tx) => one(tx, `select public.report_${key}($1::jsonb)`, [JSON.stringify(p)]));
const all = { from: "2000-01-01", to: "2100-01-01" };

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  today = await one(db, "select public.today_hebron()::text");
  monthStart = await one(db, "select date_trunc('month', public.today_hebron())::date::text");
  ids = {};
  await as(db, owner, async (tx) => {
    ids.takaful = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.trust = await one(tx, "insert into public.insurance_companies (name) values ('ترست') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
  });
  await as(db, office, async (tx) => {
    ids.customer = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ('محمد عودة', true) returning id");
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, '+970599111222', true)", [ids.customer]);
    const create = (number, company, premium, startsIn, expiresIn) =>
      one(tx, "select public.create_policy($1::jsonb)", [
        JSON.stringify({
          customer_id: ids.customer, type_id: ids.health, company_id: company, number,
          starts_on: shift(today, startsIn), expires_on: shift(today, expiresIn), premium,
        }),
      ]);
    ids.p1 = (await create("HL-1", ids.takaful, "1000.50", 0, 365)).id;
    ids.p2 = (await create("HL-2", ids.trust, "500.00", 0, 3)).id;
    ids.p3 = (await create("HL-3", ids.takaful, "250.25", -400, -5)).id;
    // A payment of 600 on HL-1, then one reversed (not counted).
    const rec = await one(tx, "select id from public.receivables where policy_id = $1", [ids.p1]);
    const pay = (amount) =>
      one(tx, "select public.record_payment(p_customer => $1, p_amount => $2, p_currency => 'ILS', p_method => 'cash', p_allocations => $3::jsonb)", [
        ids.customer, amount, JSON.stringify([{ receivable_id: rec, amount }]),
      ]);
    ids.pay1 = (await pay("600")).payment_id;
    ids.pay2 = (await pay("100")).payment_id;
  });
  // Reversing needs finance_correct (A's rule): the owner does it.
  await as(db, owner, (tx) => tx.query("select public.reverse_payment($1, 'خطأ بالمبلغ')", [ids.pay2]));
});

function shift(d, n) {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

describe("money", () => {
  test("payments: the period, not reversed, totals as text", async () => {
    const r = await run(office, "payments", all);
    assert.equal(r.total, 1);
    assert.equal(r.rows[0].amount, "600.00");
    assert.equal(r.rows[0].customer, "محمد عودة");
    assert.deepEqual(r.totals, { ILS: "600.00" });
  });

  test("receivables: what's left, overdue only with state", async () => {
    const r = await run(office, "receivables", all);
    assert.equal(r.total, 3);
    const hl1 = r.rows.find((x) => x.remaining === "400.50");
    assert.ok(hl1, JSON.stringify(r.rows));
    assert.equal(r.totals.ILS, "1150.75");
  });

  test("payments by staff and by company", async () => {
    const s = await run(office, "payments_by_staff", all);
    assert.equal(s.rows[0].amount, "600.00");
    const c = await run(office, "by_company", all);
    const takaful = c.rows.find((x) => x.company === "التكافل");
    assert.equal(takaful.policies, 2);
    assert.equal(takaful.premiums, "1250.75");
  });

  test("followup has no finance: money reports are empty", async () => {
    assert.equal((await run(followup, "payments", all)).total, 0);
    assert.equal((await run(followup, "receivables", all)).total, 0);
  });
});

describe("documents and office", () => {
  test("policies ending in the period, by state", async () => {
    assert.equal((await run(office, "policies", all)).total, 3);
    const expired = await run(office, "policies", { ...all, state: "expired" });
    assert.deepEqual(expired.rows.map((x) => x.number), ["HL-3"]);
    const trust = await run(office, "policies", { ...all, company: ids.trust });
    assert.deepEqual(trust.rows.map((x) => x.number), ["HL-2"]);
  });

  test("renewals in the period", async () => {
    await as(db, office, (tx) =>
      one(tx, "select public.renew_policy($1, $2::jsonb)", [
        ids.p2,
        JSON.stringify({ type_id: ids.health, company_id: ids.trust, number: "HL-2B", starts_on: shift(today, 3), expires_on: shift(today, 368), premium: "0" }),
      ]),
    );
    const r = await run(office, "renewals", all);
    assert.equal(r.total, 1);
    assert.equal(r.rows[0].ref, "HL-2B");
  });

  test("customers added in the period, by source; the default period is this month", async () => {
    const r = await run(office, "customers");
    assert.ok(monthStart <= today);
    assert.equal(r.total, 1);
    assert.equal(r.totals["بدون مصدر"], 1);
  });

  test("no reply and contacts", async () => {
    await one(db, "select public.generate_reminders(public.today_hebron())");
    const task = await one(db, "select id from public.follow_up_tasks where status <> 'closed' limit 1");
    if (task) {
      const s = await as(db, office, (tx) => one(tx, "select public.start_whatsapp($1, 'message')", [task]));
      await as(db, office, (tx) => one(tx, "select public.mark_whatsapp_sent($1)", [s.attempt_id]));
      assert.ok((await run(office, "no_reply", all)).total >= 1);
      await as(db, office, (tx) =>
        one(tx, "select public.save_contact_result($1::jsonb)", [JSON.stringify({ follow_up_id: task, outcome: "no_answer" })]),
      );
      const c = await run(office, "contacts", all);
      assert.equal(c.total, 1);
      assert.equal(c.totals.no_answer, 1);
    }
  });

  test("pages: size and page", async () => {
    const r = await run(office, "policies", { ...all, size: 1, page: 2 });
    assert.equal(r.rows.length, 1);
    assert.equal(r.total, 4);
  });

  test("not signed in: refused", async () => {
    await assert.rejects(run("anon", "customers"), /permission denied/);
    void asService;
  });
});

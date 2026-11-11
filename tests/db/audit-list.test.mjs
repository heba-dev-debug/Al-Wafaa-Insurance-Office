// 3.6: the audit log screen. Only the changed fields before and after, filters by area, staff,
// record and search, the reason, and only for the audit permission.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, corrector, cust, payment;

const list = (args = {}, who = owner) =>
  as(db, who, async (tx) => {
    const names = Object.keys(args);
    const { rows } = await tx.query(
      `select * from public.audit_list(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")})`,
      Object.values(args),
    );
    return rows;
  });

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner", mfa: false });
  office = await addStaff(db, { role: "office" });
  corrector = await addStaff(db, { role: "office", extra: ["finance_correct"] });
  cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('سامي عودة') returning id"));
  await as(db, office, (tx) => tx.query("update public.customers set full_name = 'سامي عوده', area = 'رام الله' where id = $1", [cust]));
  payment = (
    await as(db, office, (tx) =>
      one(tx, "select public.record_payment(p_customer => $1, p_amount => '700', p_currency => 'ILS', p_method => 'cash', p_as_credit => true)", [cust]),
    )
  ).payment_id;
  await as(db, corrector, (tx) => tx.query("select public.reverse_payment($1, 'خطأ بالإدخال')", [payment]));
});

describe("audit_list", () => {
  test("newest first, who did it, and the record's number", async () => {
    const rows = await list();
    assert.equal(rows[0].table_name, "payment_reversals");
    assert.equal(rows[0].staff_name, `Test ${corrector.username}`);
    assert.match(rows[0].record_ref, /^P-\d+/);
    assert.equal(rows[0].reason, "خطأ بالإدخال");
    assert.equal(rows[0].category, "finance");
  });

  test("an update shows only the fields that changed, before and after", async () => {
    const rows = await list({ p_table: "customers", p_record: cust });
    const update = rows.find((r) => r.action === "update");
    assert.deepEqual(Object.keys(update.before).sort(), ["area", "full_name"]);
    assert.equal(update.before.full_name, "سامي عودة");
    assert.equal(update.after.full_name, "سامي عوده");
    assert.equal(update.after.area, "رام الله");
    const insert = rows.find((r) => r.action === "insert");
    assert.equal(insert.before, null);
    assert.equal(insert.after.full_name, "سامي عودة");
    assert.ok(!("created_at" in insert.after) && !("id" in insert.after));
  });

  test("filters: area, staff, search by record number or staff name", async () => {
    const finance = await list({ p_category: "finance" });
    assert.ok(finance.length > 0 && finance.every((r) => r.category === "finance"));
    const customers = await list({ p_category: "customers" });
    assert.ok(customers.every((r) => r.category === "customers"));

    const mine = await list({ p_staff: corrector.staffId });
    assert.ok(mine.every((r) => r.staff_id === corrector.staffId));

    const number = await one(db, "select number from public.payments where id = $1", [payment]);
    const byNumber = await list({ p_q: number.toLowerCase() });
    assert.ok(byNumber.length >= 2 && byNumber.every((r) => r.record_ref === number));

    const byName = await list({ p_q: corrector.username });
    // What they did, and their own staff record (its reference is the username).
    assert.ok(byName.some((r) => r.staff_id === corrector.staffId));
    assert.ok(byName.every((r) => r.staff_id === corrector.staffId || r.record_ref === corrector.username));

    assert.ok((await list({ p_q: cust })).every((r) => r.record_id === cust));
  });

  test("dates in Palestine time, and paging with the total", async () => {
    const today = await one(db, "select public.today_hebron()::text");
    const all = await list({ p_from: today, p_to: today });
    assert.ok(all.length > 0);
    assert.equal((await list({ p_from: "2000-01-01", p_to: "2000-01-02" })).length, 0);
    const page2 = await list({ p_page: 2, p_page_size: 2 });
    assert.equal(page2.length, 2);
    assert.equal(Number(page2[0].total), (await list()).length);
  });

  test("many rows: only the page gets its ref and name, so it stays fast (#91)", async () => {
    await db.query(`
      insert into public.audit_log (table_name, record_id, action, new_data, staff_id, at)
      select 'customer_phones', gen_random_uuid(), 'insert',
        jsonb_build_object('customer_id', $1::text), $2::uuid, now() - make_interval(secs => g)
      from generate_series(1, 30000) g`, [cust, office.staffId]);
    const started = Date.now();
    const rows = await list();
    const elapsed = Date.now() - started;
    assert.equal(rows.length, 50);
    assert.ok(Number(rows[0].total) > 30000);
    assert.ok(elapsed < 3000, `took ${elapsed}ms`);
    const number = await one(db, "select number from public.customers where id = $1", [cust]);
    assert.equal(Number((await list({ p_q: number }))[0].total) >= 30000, true);
  });

  test("only for the audit permission", async () => {
    assert.equal((await list({}, office)).length, 0);
  });
});

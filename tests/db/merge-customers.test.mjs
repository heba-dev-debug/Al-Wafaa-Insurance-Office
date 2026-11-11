// 4.4: merging two duplicate customers (D-16, #47). Everything moves to the one we keep, money
// included with its amounts untouched, the duplicate is archived with merged_into_id, and every
// moved row is in the audit log with the reason. The manager alone merges.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, ids;

const merge = (who, keep, dup, reason = "نفس الشخص من Excel") =>
  as(db, who, (tx) => one(tx, "select public.merge_customers($1, $2, $3)", [keep, dup, reason]));
const preview = (who, keep, dup) => as(db, who, (tx) => one(tx, "select public.merge_preview($1, $2)", [keep, dup]));
const balance = (c) =>
  one(db, "select coalesce(sum(remaining - credit), 0)::numeric(14,2)::text from public.customer_balances where customer_id = $1", [c]);

let n = 0;
const newCustomer = (name, phone) =>
  as(db, office, async (tx) => {
    const c = await one(tx, "insert into public.customers (full_name) values ($1) returning id", [name]);
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [c, phone]);
    return c;
  });

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.car = await one(tx, "insert into public.insurance_types (name, subject) values ('سيارة شامل', 'vehicle') returning id");
  });
  ids.keep = await newCustomer("محمد عودة", "+970599100001");
  ids.dup = await newCustomer("محمد عوده", "+970599100001");
  await as(db, office, async (tx) => {
    await tx.query("insert into public.customer_phones (customer_id, phone) values ($1, '+970599100002')", [ids.dup]);
    await tx.query("select public.set_identity($1, 'national_id', '401234567')", [ids.keep]);
    await tx.query("select public.set_identity($1, 'national_id', '401234567')", [ids.dup]);
    ids.vehicle = await one(tx, "insert into public.vehicles (customer_id, plate) values ($1, '7-4521-95') returning id", [ids.dup]);
    const pol = await one(tx, "select public.create_policy($1::jsonb)", [
      JSON.stringify({
        customer_id: ids.dup, type_id: ids.car, company_id: ids.company, vehicle_id: ids.vehicle,
        number: "CAR-1", starts_on: "2026-11-01", expires_on: "2027-11-01", premium: "1000.00",
      }),
    ]);
    assert.equal(pol.ok, true, JSON.stringify(pol));
    ids.policy = pol.id;
    ids.payment = (
      await one(tx, "select public.record_payment(p_customer => $1, p_amount => '400', p_currency => 'ILS', p_method => 'cash')", [ids.dup])
    ).payment_id;
    await tx.query("insert into public.receivables (customer_id, description, amount, due_on) values ($1, 'رسوم', '50.00', '2026-11-01')", [ids.keep]);
  });
  await as(db, owner, (tx) => tx.query("select public.send_portal_link($1)", [ids.dup]));
});

describe("merge_customers", () => {
  test("only the manager, with a reason, and two different live customers", async () => {
    assert.equal((await merge(office, ids.keep, ids.dup)).code, "forbidden");
    assert.equal((await preview(office, ids.keep, ids.dup)).code, "forbidden");
    assert.equal((await merge(owner, ids.keep, ids.dup, "  ")).field, "reason");
    assert.equal((await merge(owner, ids.keep, ids.keep)).code, "invalid_input");
  });

  test("the preview counts what will move", async () => {
    const p = await preview(owner, ids.keep, ids.dup);
    assert.equal(p.ok, true, JSON.stringify(p));
    assert.equal(p.moves["public.policies"], 1);
    assert.equal(p.moves["public.receivables"], 1);
    assert.equal(p.moves["public.payments"], 1);
    assert.equal(p.moves["public.vehicles"], 1);
  });

  test("everything moves, money too, with the balance and amounts as they were", async () => {
    const before = Number(await balance(ids.keep)) + Number(await balance(ids.dup));
    const amounts = await one(db, "select json_agg(amount order by number) from public.payments");
    const res = await merge(owner, ids.keep, ids.dup);
    assert.equal(res.ok, true, JSON.stringify(res));

    for (const t of ["policies", "vehicles", "receivables", "payments", "customer_phones", "portal_links"]) {
      assert.equal(Number(await one(db, `select count(*) from public.${t} where customer_id = $1`, [ids.dup])), 0, t);
    }
    assert.equal(Number(await balance(ids.keep)), before);
    assert.equal(Number(await balance(ids.keep)), 650);
    assert.deepEqual(await one(db, "select json_agg(amount order by number) from public.payments"), amounts);

    const dup = await one(db, "select row_to_json(c) from public.customers c where id = $1", [ids.dup]);
    assert.equal(dup.merged_into_id, ids.keep);
    assert.ok(dup.archived_at);
    assert.match(dup.archive_reason, /^انضم لـ C-\d+: نفس الشخص من Excel$/);
  });

  test("no doubles: the same phone, a second main phone, a second ID, a second open link", async () => {
    const phones = await one(
      db,
      "select json_agg(json_build_object('phone', phone, 'primary', is_primary) order by phone) from public.customer_phones where customer_id = $1 and archived_at is null",
      [ids.keep],
    );
    assert.deepEqual(phones, [
      { phone: "+970599100001", primary: true },
      { phone: "+970599100002", primary: false },
    ]);
    assert.equal(Number(await one(db, "select count(*) from public.customer_identities where customer_id = $1 and archived_at is null", [ids.keep])), 1);
    assert.equal(Number(await one(db, "select count(*) from public.portal_links where customer_id = $1 and revoked_at is null", [ids.keep])), 0);
  });

  test("the statement of the one we keep has the duplicate's lines, and paying it works", async () => {
    const rows = await as(db, office, (tx) => tx.query("select kind, debit, credit from public.customer_statement($1)", [ids.keep]).then((r) => r.rows));
    assert.equal(rows.length, 3);
    const paid = await as(db, office, (tx) =>
      one(tx, "select public.record_payment(p_customer => $1, p_amount => '650', p_currency => 'ILS', p_method => 'cash')", [ids.keep]),
    );
    assert.ok(paid.payment_id, JSON.stringify(paid));
    assert.equal(Number(await balance(ids.keep)), 0);
  });

  test("every moved row is in the audit log with the reason", async () => {
    const logged = await one(
      db,
      "select count(*) from public.audit_log where table_name = 'payments' and action = 'update' and record_id = $1 and reason like 'دمج %نفس الشخص من Excel'",
      [ids.payment],
    );
    assert.equal(Number(logged), 1);
  });

  test("outside a merge, money still never changes customer", async () => {
    await assert.rejects(
      asService(db, ids.payment, ids.dup),
      /never change/,
    );
  });

  test("a merged customer can't be merged again", async () => {
    assert.equal((await merge(owner, ids.keep, ids.dup)).code, "invalid_input");
  });
});

async function asService(database, payment, customer) {
  await database.query("update public.payments set customer_id = $2 where id = $1", [payment, customer]);
}

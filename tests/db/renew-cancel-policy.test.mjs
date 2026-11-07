// 4.8: renew_policy() and cancel_policy() — a renewal is a new policy, once only (D-19);
// cancelling needs a reason (D-20).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, ids;

const call = (who, sql, params) => as(db, who, (tx) => one(tx, sql, params));
const create = (who, p) => call(who, "select public.create_policy($1::jsonb)", [JSON.stringify(p)]);
const renew = (who, oldId, p) => call(who, "select public.renew_policy($1, $2::jsonb)", [oldId, JSON.stringify(p)]);
const cancel = (who, id, reason) => call(who, "select public.cancel_policy($1, $2)", [id, reason]);
const status = (id) => one(db, "select status from public.policies where id = $1", [id]);

let n = 0;
const form = (extra = {}) => ({
  type_id: ids.health,
  company_id: ids.company,
  number: `HL-${++n}`,
  starts_on: "2027-11-01",
  expires_on: "2028-11-01",
  premium: "900.00",
  ...extra,
});

async function newPolicy() {
  const res = await create(office, { ...form({ starts_on: "2026-11-01", expires_on: "2027-11-01" }), customer_id: ids.customer });
  assert.equal(res.ok, true, JSON.stringify(res));
  return res.id;
}

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
  });
  await as(db, office, async (tx) => {
    ids.customer = await one(tx, "insert into public.customers (full_name) values ('محمد عودة') returning id");
    ids.other = await one(tx, "insert into public.customers (full_name) values ('رنا سعيد') returning id");
  });
});

describe("renewing", () => {
  test("the new policy points back, the old one is renewed, and the new premium is owed", async () => {
    const old = await newPolicy();
    const res = await renew(office, old, form());
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(await status(old), "renewed");
    assert.equal(await one(db, "select renewed_from_id from public.policies where id = $1", [res.id]), old);
    assert.equal(await one(db, "select customer_id from public.policies where id = $1", [res.id]), ids.customer);
    assert.equal(await one(db, "select amount::text from public.receivables where policy_id = $1", [res.id]), "900.00");
  });

  test("only once: a second renewal is already_renewed", async () => {
    const old = await newPolicy();
    assert.equal((await renew(office, old, form())).ok, true);
    assert.equal((await renew(office, old, form())).code, "already_renewed");
  });

  test("the customer always comes from the old policy", async () => {
    const old = await newPolicy();
    const res = await renew(office, old, { ...form(), customer_id: ids.other });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(await one(db, "select customer_id from public.policies where id = $1", [res.id]), ids.customer);
  });

  test("the same number at the same company is refused, and nothing changes", async () => {
    const old = await newPolicy();
    const number = await one(db, "select number from public.policies where id = $1", [old]);
    const res = await renew(office, old, form({ number }));
    assert.equal(res.field, "number");
    assert.equal(await status(old), "active");
  });

  test("a cancelled policy isn't renewed; followup can't renew", async () => {
    const old = await newPolicy();
    assert.equal((await cancel(office, old, "العميل باع السيارة")).ok, true);
    assert.equal((await renew(office, old, form())).code, "invalid_input");
    const other = await newPolicy();
    assert.equal((await renew(followup, other, form())).code, "forbidden");
    assert.equal(await status(other), "active");
  });
});

describe("cancelling", () => {
  test("with a reason: cancelled, the reason kept, and in the audit log", async () => {
    const id = await newPolicy();
    const res = await cancel(office, id, "  العميل باع السيارة ");
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(await status(id), "cancelled");
    assert.equal(await one(db, "select cancel_reason from public.policies where id = $1", [id]), "العميل باع السيارة");
    const reason = await one(
      db,
      "select reason from public.audit_log where table_name = 'policies' and record_id = $1 and action = 'update' order by id desc limit 1",
      [id],
    );
    assert.equal(reason, "العميل باع السيارة");
  });

  test("the receivable stays (money is settled in A's screens)", async () => {
    const id = await newPolicy();
    await cancel(office, id, "إلغاء من الشركة");
    assert.equal(await one(db, "select count(*)::int from public.receivables where policy_id = $1 and archived_at is null", [id]), 1);
  });

  test("refused: no reason, twice, a renewed one, followup", async () => {
    const id = await newPolicy();
    assert.equal((await cancel(office, id, " ")).field, "reason");
    assert.equal((await cancel(followup, id, "سبب كافي")).code, "forbidden");
    await cancel(office, id, "سبب كافي");
    assert.equal((await cancel(office, id, "مرة ثانية")).code, "invalid_input");
    const old = await newPolicy();
    await renew(office, old, form());
    assert.equal((await cancel(office, old, "سبب كافي")).code, "already_renewed");
  });
});

describe("policy_detail", () => {
  const detail = (who, id) => call(who, "select public.policy_detail($1)", [id]);

  test("the data, the money as text, and the whole renewal chain from any link", async () => {
    const first = await newPolicy();
    const second = (await renew(office, first, form({ premium: "1000.50" }))).id;
    const third = (await renew(office, second, form({ starts_on: "2028-11-01", expires_on: "2029-11-01" }))).id;

    const d = await detail(office, second);
    assert.equal(d.status, "renewed");
    assert.equal(d.premium, "1000.50");
    assert.equal(d.customer.name, "محمد عودة");
    assert.equal(d.type.subject, "none");
    assert.deepEqual(d.money, [{ currency: "ILS", due: "1000.50", paid: "0.00", remaining: "1000.50", payments: 0 }]);
    assert.deepEqual(d.chain.map((c) => c.id), [third, second, first]);
    assert.deepEqual(d.chain.map((c) => c.is_this), [false, true, false]);
  });

  test("followup sees the policy but no money; unknown ids give null", async () => {
    const id = await newPolicy();
    const d = await detail(followup, id);
    assert.equal(d.number.startsWith("HL-"), true);
    assert.equal(d.money, null);
    assert.equal(await detail(office, "00000000-0000-0000-0000-000000000000"), null);
  });
});

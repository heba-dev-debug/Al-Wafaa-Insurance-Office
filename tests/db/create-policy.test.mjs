// 4.7: create_policy() — the policy, its receivable and its paper reference, together or not at all.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, noFinance, ids;

const create = (who, p) => as(db, who, (tx) => one(tx, "select public.create_policy($1::jsonb)", [JSON.stringify(p)]));
const count = (sql, params = []) => one(db, sql, params).then(Number);

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  noFinance = await addStaff(db, { role: "office", revoked: ["finance", "archive"] });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.car = await one(tx, "insert into public.insurance_types (name, subject) values ('سيارة شامل', 'vehicle') returning id");
    ids.home = await one(tx, "insert into public.insurance_types (name, subject) values ('منزل', 'property') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
  });
  await as(db, office, async (tx) => {
    ids.customer = await one(tx, "insert into public.customers (full_name) values ('محمد عودة') returning id");
    ids.other = await one(tx, "insert into public.customers (full_name) values ('رنا سعيد') returning id");
    ids.vehicle = await one(tx, "insert into public.vehicles (customer_id, plate) values ($1, '7-4521-95') returning id", [ids.customer]);
    ids.otherVehicle = await one(tx, "insert into public.vehicles (customer_id, plate) values ($1, '9-1187-94') returning id", [ids.other]);
    ids.ledger = await one(tx, "insert into public.ledgers (kind, number) values ('policies', 3) returning id");
  });
});

const base = (extra = {}) => ({
  customer_id: ids.customer,
  type_id: ids.health,
  company_id: ids.company,
  number: `HL-${Math.random().toString(36).slice(2, 8)}`,
  starts_on: "2026-11-01",
  expires_on: "2027-11-01",
  premium: "800.00",
  ...extra,
});

describe("saving", () => {
  test("the policy and a receivable for the premium, with the customer, currency and policy", async () => {
    const res = await create(office, base({ premium: "1250.50", currency: "JOD" }));
    assert.equal(res.ok, true, JSON.stringify(res));
    const rec = await one(db, "select row_to_json(r) from public.receivables r where r.policy_id = $1", [res.id]);
    assert.equal(rec.amount, 1250.5);
    assert.equal(rec.currency, "JOD");
    assert.equal(rec.customer_id, ids.customer);
    assert.equal(rec.due_on, "2026-11-01");
    assert.equal(rec.number, res.receivable_number);
    assert.equal(await one(db, "select status from public.policies where id = $1", [res.id]), "active");
  });

  test("a premium of 0 makes no receivable", async () => {
    const res = await create(office, base({ premium: "0" }));
    assert.equal(res.ok, true);
    assert.equal(res.receivable_id, null);
    assert.equal(await count("select count(*) from public.receivables where policy_id = $1", [res.id]), 0);
  });

  test("a vehicle type with a chosen vehicle, or a new one added on the way", async () => {
    const chosen = await create(office, base({ type_id: ids.car, vehicle_id: ids.vehicle }));
    assert.equal(chosen.ok, true, JSON.stringify(chosen));
    const added = await create(office, base({ type_id: ids.car, new_vehicle: { plate: "4-7730-96", make: "Kia", year: "2020" } }));
    assert.equal(added.ok, true, JSON.stringify(added));
    const v = await one(db, "select row_to_json(v) from public.vehicles v join public.policies p on p.vehicle_id = v.id where p.id = $1", [added.id]);
    assert.equal(v.customer_id, ids.customer);
    assert.equal(v.make, "Kia");
  });

  test("a property type with a new property", async () => {
    const res = await create(office, base({ type_id: ids.home, new_property: { kind: "house", area: "رام الله" } }));
    assert.equal(res.ok, true, JSON.stringify(res));
  });

  test("the paper reference points at the policy", async () => {
    const res = await create(office, base({ paper_ref: { ledger_id: ids.ledger, page: "12", receipt_no: "٤٥" } }));
    assert.equal(res.ok, true, JSON.stringify(res));
    const ref = await one(db, "select row_to_json(r) from public.paper_refs r where r.policy_id = $1", [res.id]);
    assert.equal(ref.page, 12);
    assert.equal(ref.receipt_no, "45");
  });

  test("the audit log has the policy and the receivable, by the person", async () => {
    const res = await create(office, base());
    const n = await count(
      "select count(*) from public.audit_log where staff_id = $1 and record_id in ($2, $3) and action = 'insert'",
      [office.staffId, res.id, res.receivable_id],
    );
    assert.equal(n, 2);
  });
});

describe("refusals", () => {
  test("the dates, the premium and the number", async () => {
    assert.equal((await create(office, base({ expires_on: "2026-10-01" }))).field, "expires_on");
    assert.equal((await create(office, base({ premium: "-5" }))).field, "premium");
    assert.equal((await create(office, base({ premium: "12.345" }))).field, "premium");
    assert.equal((await create(office, base({ number: " " }))).field, "number");
  });

  test("a live policy number twice at the same company", async () => {
    await create(office, base({ number: "TK-2025-88140" }));
    const res = await create(office, base({ number: "tk 2025 88140" }));
    assert.equal(res.field, "number");
  });

  test("a vehicle type needs a vehicle, and it has to be the customer's", async () => {
    assert.equal((await create(office, base({ type_id: ids.car }))).field, "vehicle");
    assert.equal((await create(office, base({ type_id: ids.car, vehicle_id: ids.otherVehicle }))).field, "vehicle");
  });

  test("a plate already on another vehicle", async () => {
    const res = await create(office, base({ type_id: ids.car, new_vehicle: { plate: "9-1187-94" } }));
    assert.equal(res.field, "vehicle.plate");
  });

  test("a receipt used twice in the ledger: nothing is saved, not even the policy", async () => {
    const before = await count("select count(*) from public.policies");
    await create(office, base({ paper_ref: { ledger_id: ids.ledger, page: "1", receipt_no: "900" } }));
    const res = await create(office, base({ number: "DUP-1", paper_ref: { ledger_id: ids.ledger, page: "2", receipt_no: "900" } }));
    assert.equal(res.code, "duplicate_receipt");
    assert.equal(await count("select count(*) from public.policies"), before + 1);
    assert.equal(await count("select count(*) from public.policies where number = 'DUP-1'"), 0);
  });

  test("followup can't; without archive no paper reference; not signed in is refused", async () => {
    assert.equal((await create(followup, base())).code, "forbidden");
    assert.equal((await create(noFinance, base({ paper_ref: { ledger_id: ids.ledger, page: "3" } }))).code, "forbidden");
    await assert.rejects(create("anon", base()), /permission denied/);
  });

  test("without finance the policy still gets its receivable", async () => {
    const res = await create(noFinance, base());
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(await count("select count(*) from public.receivables where policy_id = $1", [res.id]), 1);
  });
});

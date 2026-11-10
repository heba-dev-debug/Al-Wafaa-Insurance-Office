// 4.6: policy_list() and policy_state_counts() — search, state, filters, money only with finance.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, ids, types, companies;

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  ids = {};
  await as(db, owner, async (tx) => {
    companies = {
      takaful: await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id"),
      trust: await one(tx, "insert into public.insurance_companies (name) values ('ترست') returning id"),
    };
    types = {
      car: await one(tx, "insert into public.insurance_types (name, subject) values ('سيارة شامل', 'vehicle') returning id"),
      health: await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id"),
    };
  });
  await as(db, office, async (tx) => {
    const odeh = await one(tx, "insert into public.customers (full_name) values ('محمد عودة') returning id");
    const saeed = await one(tx, "insert into public.customers (full_name) values ('رنا سعيد') returning id");
    const car = await one(tx, "insert into public.vehicles (customer_id, plate) values ($1, '7-4521-95') returning id", [odeh]);
    const add = (key, number, customer, type, company, vehicle, from, to, premium) =>
      one(
        tx,
        `insert into public.policies (number, customer_id, type_id, company_id, vehicle_id, starts_on, expires_on, premium)
         values ($1, $2, $3, $4, $5, public.today_hebron() + $6::int, public.today_hebron() + $7::int, $8) returning id`,
        [number, customer, type, company, vehicle, from, to, premium],
      ).then((id) => (ids[key] = id));
    await add("carExpired", "TK-2025-88140", odeh, types.car, companies.takaful, car, -366, -1, "2600.00");
    await add("healthSoon", "HL-2026-001", saeed, types.health, companies.trust, null, -300, 3, "800.00");
    await add("healthLater", "HL-2026-002", odeh, types.health, companies.takaful, null, 0, 200, "1150.00");
  });
  // A receivable of 2,600 on the car policy, nothing paid yet (A's money, inserted as the database owner).
  const custOfCar = await one(db, "select customer_id from public.policies where id = $1", [ids.carExpired]);
  ids.receivable = await one(db, "insert into public.receivables (customer_id, policy_id, description, amount, due_on) values ($1, $2, 'قسط سيارة', 2600, current_date) returning id", [custOfCar, ids.carExpired]);
});

const list = (who, args = {}) =>
  as(db, who, (tx) =>
    tx
      .query("select * from public.policy_list($1, $2, $3, $4, null, $5, $6, $7, $8, 50)", [
        args.q ?? null,
        args.state ?? "all",
        args.type ?? null,
        args.company ?? null,
        args.before ?? null,
        args.sort ?? "expires",
        args.dir ?? "asc",
        args.page ?? 1,
      ])
      .then((r) => r.rows),
  );

describe("search and state", () => {
  test("by policy number in any spelling, by customer name, by part of a plate", async () => {
    assert.deepEqual((await list(office, { q: "tk 2025 88140" })).map((r) => r.id), [ids.carExpired]);
    assert.deepEqual((await list(office, { q: "سعيد" })).map((r) => r.id), [ids.healthSoon]);
    assert.deepEqual((await list(office, { q: "4521" })).map((r) => r.id), [ids.carExpired]);
  });

  test("states come from the date: expired, expiring, active", async () => {
    assert.deepEqual((await list(office, { state: "expired" })).map((r) => r.id), [ids.carExpired]);
    assert.deepEqual((await list(office, { state: "expiring" })).map((r) => [r.id, r.days_left]), [[ids.healthSoon, 3]]);
    assert.deepEqual((await list(office, { state: "active" })).map((r) => r.id), [ids.healthLater]);
  });

  test("filters: type, company, expires before; sorted by expiry", async () => {
    assert.deepEqual((await list(office, { type: types.car })).map((r) => r.id), [ids.carExpired]);
    assert.deepEqual((await list(office, { company: companies.trust })).map((r) => r.id), [ids.healthSoon]);
    const before = await one(db, "select (public.today_hebron() + 10)::text");
    assert.deepEqual((await list(office, { before })).map((r) => r.id), [ids.carExpired, ids.healthSoon]);
  });

  test("row details: customer, type, company, the plate, the total", async () => {
    const [row] = await list(office, { q: "TK-2025-88140" });
    assert.equal(row.customer_name, "محمد عودة");
    assert.equal(row.type_name, "سيارة شامل");
    assert.equal(row.company_name, "التكافل");
    assert.equal(row.subject, "7-4521-95");
    assert.equal(Number(row.total), 1);
  });
});

describe("money only with finance (D-24)", () => {
  test("office sees what's left on the policy; followup gets null, never a 0 that looks paid", async () => {
    const [mine] = await list(office, { q: "TK-2025-88140" });
    assert.equal(mine.remaining, "2600.00");
    const [theirs] = await list(followup, { q: "TK-2025-88140" });
    assert.equal(theirs.remaining, null);
  });
});

describe("counts and rights", () => {
  test("policy_state_counts gives each state's number", async () => {
    const counts = await as(db, office, (tx) =>
      tx.query("select state, n from public.policy_state_counts()").then((r) => Object.fromEntries(r.rows.map((x) => [x.state, Number(x.n)]))),
    );
    assert.deepEqual(counts, { active: 1, expired: 1, expiring: 1 });
  });

  test("without the policies permission: nothing; not signed in: refused", async () => {
    const noPolicies = await addStaff(db, { role: "office", revoked: ["policies"] });
    assert.equal((await list(noPolicies)).length, 0);
    await assert.rejects(list("anon"), /permission denied/);
  });
});

describe("live (7.3)", () => {
  test("active and expiring, never expired, renewed or cancelled", async () => {
    const rows = await list(office, { state: "live" });
    assert.deepEqual(rows.map((r) => r.id).sort(), [ids.healthSoon, ids.healthLater].sort());
  });
});

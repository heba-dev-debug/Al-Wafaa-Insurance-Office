// 1.5: insurance companies and types, policies, and policies_with_state (R-4, D-19, D-20, D-38).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, cust, other, car, othersCar, house, types, company;

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  await as(db, office, async (tx) => {
    cust = await one(tx, "insert into public.customers (full_name) values ('صاحب البوليصة') returning id");
    other = await one(tx, "insert into public.customers (full_name) values ('عميل ثاني') returning id");
    car = await one(tx, "insert into public.vehicles (customer_id, plate) values ($1, '7-4521-95') returning id", [cust]);
    othersCar = await one(tx, "insert into public.vehicles (customer_id, plate) values ($1, '5-2210-91') returning id", [other]);
    house = await one(tx, "insert into public.properties (customer_id, kind, area) values ($1, 'house', 'رام الله') returning id", [cust]);
  });
  await as(db, owner, async (tx) => {
    company = await one(tx, "insert into public.insurance_companies (name) values ('شركة التكافل') returning id");
    types = {
      car: await one(tx, "insert into public.insurance_types (name, subject) values ('تأمين سيارة شامل', 'vehicle') returning id"),
      home: await one(tx, "insert into public.insurance_types (name, subject) values ('تأمين مباني', 'property') returning id"),
      health: await one(tx, "insert into public.insurance_types (name, subject) values ('تأمين صحي', 'none') returning id"),
    };
  });
});

const addPolicy = (who, p) =>
  as(db, who, (tx) =>
    one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, vehicle_id, property_id, starts_on, expires_on, premium)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [p.number, p.customer ?? cust, p.type, p.company ?? company, p.vehicle ?? null, p.property ?? null, p.starts, p.expires, p.premium ?? "2400.00"],
    ),
  );
// Errors follow A's pattern: message invalid_input, the reason in detail.
const detail = (re) => (e) => re.test(`${e.message} ${e.detail ?? ""}`);
const today = () => one(db, "select public.today_hebron()::text");
const addDays = async (n) => one(db, "select (public.today_hebron() + $1::int)::text", [n]);

describe("lists (4.10)", () => {
  test("settings adds companies and types; office reads but can't add", async () => {
    await assert.rejects(
      as(db, office, (tx) => tx.query("insert into public.insurance_companies (name) values ('ترست')")),
      /row-level security/,
    );
    const n = await as(db, followup, (tx) => one(tx, "select count(*)::int from public.insurance_types"));
    assert.equal(n, 3);
  });

  test("the same company name twice, in any spelling, is refused", async () => {
    await assert.rejects(
      as(db, owner, (tx) => tx.query("insert into public.insurance_companies (name) values ('شركه التكافل')")),
      /insurance_companies_name_key/,
    );
  });
});

describe("policies", () => {
  test("a car policy needs the customer's own car", async () => {
    const id = await addPolicy(office, { number: "TK-1", type: types.car, vehicle: car, starts: await today(), expires: await addDays(365) });
    assert.ok(id);
    await assert.rejects(addPolicy(office, { number: "TK-2", type: types.car, starts: await today(), expires: await addDays(365) }), detail(/needs a vehicle/));
    await assert.rejects(
      addPolicy(office, { number: "TK-3", type: types.car, vehicle: othersCar, starts: await today(), expires: await addDays(365) }),
      detail(/belongs to another customer/),
    );
  });

  test("a property policy needs a property; health has neither", async () => {
    await addPolicy(office, { number: "HM-1", type: types.home, property: house, starts: await today(), expires: await addDays(365) });
    await assert.rejects(
      addPolicy(office, { number: "HL-1", type: types.health, vehicle: car, starts: await today(), expires: await addDays(365) }),
      detail(/has no vehicle or property/),
    );
    await addPolicy(office, { number: "HL-2", type: types.health, starts: await today(), expires: await addDays(365) });
  });

  test("dates: it must end after it starts", async () => {
    await assert.rejects(
      addPolicy(office, { number: "BAD-1", type: types.health, starts: await addDays(10), expires: await addDays(5) }),
      /policies_dates/,
    );
  });

  test("one live policy per number at a company, in any spelling", async () => {
    await assert.rejects(
      addPolicy(office, { number: "tk 1", type: types.car, vehicle: car, starts: await today(), expires: await addDays(365) }),
      /policies_live_number_key/,
    );
  });

  test("cancelling needs a reason, and a cancelled policy stays cancelled", async () => {
    const id = await addPolicy(office, { number: "CX-1", type: types.health, starts: await today(), expires: await addDays(365) });
    await assert.rejects(
      as(db, office, (tx) => tx.query("update public.policies set status = 'cancelled' where id = $1", [id])),
      /policies_cancel_has_reason/,
    );
    await as(db, office, (tx) => tx.query("update public.policies set status = 'cancelled', cancel_reason = 'العميل باع السيارة' where id = $1", [id]));
    await assert.rejects(
      as(db, office, (tx) => tx.query("update public.policies set status = 'active' where id = $1", [id])),
      detail(/stays cancelled/),
    );
  });

  test("'renewed' only through a new policy that points back (D-19), and only once", async () => {
    const old = await addPolicy(office, { number: "RN-1", type: types.health, starts: await addDays(-365), expires: await addDays(-1) });
    await assert.rejects(
      as(db, office, (tx) => tx.query("update public.policies set status = 'renewed' where id = $1", [old])),
      detail(/renewed only by adding its new policy/),
    );
    await asService(db, async (tx) => {
      await tx.query(
        `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium, renewed_from_id)
         values ('RN-2', $1, $2, $3, public.today_hebron(), public.today_hebron() + 365, 2500, $4)`,
        [cust, types.health, company, old],
      );
      await tx.query("update public.policies set status = 'renewed' where id = $1", [old]);
    });
    assert.equal(await one(db, "select status from public.policies where id = $1", [old]), "renewed");
    await assert.rejects(
      asService(db, (tx) =>
        tx.query(
          `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium, renewed_from_id)
           values ('RN-3', $1, $2, $3, public.today_hebron(), public.today_hebron() + 365, 2500, $4)`,
          [cust, types.health, company, old],
        ),
      ),
      /policies_renewed_once/,
    );
  });

  test("renewed_from_id can't be set by staff directly (renew_policy, 4.8)", async () => {
    await assert.rejects(
      as(db, office, (tx) =>
        tx.query(
          `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium, renewed_from_id)
           values ('X', $1, $2, $3, public.today_hebron(), public.today_hebron() + 1, 1, $1)`,
          [cust, types.health, company],
        ),
      ),
      /permission denied/,
    );
  });
});

describe("policies_with_state (D-20)", () => {
  test("active turns into expiring within 7 days and expired after the date, by itself", async () => {
    const soon = await addPolicy(office, { number: "ST-1", type: types.health, starts: await addDays(-300), expires: await addDays(3) });
    const gone = await addPolicy(office, { number: "ST-2", type: types.health, starts: await addDays(-400), expires: await addDays(-2) });
    const fine = await addPolicy(office, { number: "ST-3", type: types.health, starts: await today(), expires: await addDays(60) });
    const states = await as(db, office, (tx) =>
      tx
        .query("select id, state, days_left from public.policies_with_state where id = any($1::uuid[])", [[soon, gone, fine]])
        .then((r) => Object.fromEntries(r.rows.map((x) => [x.id, [x.state, x.days_left]]))),
    );
    assert.deepEqual(states[soon], ["expiring", 3]);
    assert.deepEqual(states[gone], ["expired", -2]);
    assert.deepEqual(states[fine], ["active", 60]);
  });
});

describe("who sees policies", () => {
  test("followup reads, can't add; staff without policies see none; delete is refused", async () => {
    assert.ok((await as(db, followup, (tx) => one(tx, "select count(*)::int from public.policies"))) > 0);
    await assert.rejects(
      addPolicy(followup, { number: "F-1", type: types.health, starts: await today(), expires: await addDays(10) }),
      /row-level security/,
    );
    const noPolicies = await addStaff(db, { role: "office", revoked: ["policies"] });
    assert.equal(await as(db, noPolicies, (tx) => one(tx, "select count(*)::int from public.policies_with_state")), 0);
    const any = await one(db, "select id from public.policies limit 1");
    await assert.rejects(asService(db, (tx) => tx.query("delete from public.policies where id = $1", [any])), /permission denied|not allowed/);
  });

  test("A's receivables now point at real policies only", async () => {
    await assert.rejects(
      db.query(
        "insert into public.receivables (customer_id, policy_id, description, amount, due_on) values ($1, gen_random_uuid(), 'قسط تجربة', 1, current_date)",
        [cust],
      ),
      /receivables_policy_fk/,
    );
  });
});

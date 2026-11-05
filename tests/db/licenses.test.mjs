// 1.6: license types, vehicle and personal licenses, numbers encrypted (R-5, D-19, D-20, D-28, D-38).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, noSensitive, cust, other, car, othersCar, drivingType, vehicleType;

// Errors follow A's pattern: message invalid_input, the reason in detail.
const detail = (re) => (e) => re.test(`${e.message} ${e.detail ?? ""}`);
const day = (n) => one(db, "select (public.today_hebron() + $1::int)::text", [n]);

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  noSensitive = await addStaff(db, { role: "office", revoked: ["sensitive"] });
  await as(db, office, async (tx) => {
    cust = await one(tx, "insert into public.customers (full_name) values ('صاحب الرخصة') returning id");
    other = await one(tx, "insert into public.customers (full_name) values ('عميل ثاني') returning id");
    car = await one(tx, "insert into public.vehicles (customer_id, plate) values ($1, '7-4521-95') returning id", [cust]);
    othersCar = await one(tx, "insert into public.vehicles (customer_id, plate) values ($1, '5-2210-91') returning id", [other]);
  });
  await as(db, owner, async (tx) => {
    drivingType = await one(tx, "insert into public.license_types (name, kind) values ('رخصة قيادة', 'personal') returning id");
    vehicleType = await one(tx, "insert into public.license_types (name, kind) values ('ترخيص مركبة', 'vehicle') returning id");
  });
});

const addVehicleLicense = (who, p) =>
  as(db, who, (tx) =>
    one(tx, "insert into public.vehicle_licenses (customer_id, vehicle_id, policy_id, expires_on) values ($1, $2, $3, $4) returning id", [
      p.customer ?? cust,
      p.vehicle ?? car,
      p.policy ?? null,
      p.expires,
    ]),
  );
const addPersonal = (who, p) =>
  as(db, who, (tx) =>
    one(tx, "insert into public.personal_licenses (customer_id, type_id, category, expires_on) values ($1, $2, $3, $4) returning id", [
      p.customer ?? cust,
      p.type ?? drivingType,
      p.category ?? "B",
      p.expires,
    ]),
  );

describe("vehicle licenses", () => {
  let lic;
  test("the vehicle must be the customer's own, and one live license per vehicle", async () => {
    lic = await addVehicleLicense(office, { expires: await day(200) });
    await assert.rejects(addVehicleLicense(office, { vehicle: othersCar, expires: await day(200) }), detail(/belongs to another customer/));
    await assert.rejects(addVehicleLicense(office, { expires: await day(300) }), /vehicle_licenses_one_live/);
  });

  test("a linked policy must be for the same customer and vehicle", async () => {
    const company = await as(db, owner, (tx) => one(tx, "insert into public.insurance_companies (name) values ('ترست') returning id"));
    const type = await as(db, owner, (tx) => one(tx, "insert into public.insurance_types (name, subject) values ('إلزامي', 'vehicle') returning id"));
    const othersPolicy = await as(db, office, (tx) =>
      one(
        tx,
        `insert into public.policies (number, customer_id, type_id, company_id, vehicle_id, starts_on, expires_on, premium)
         values ('P-9', $1, $2, $3, $4, public.today_hebron(), public.today_hebron() + 365, 900) returning id`,
        [other, type, company, othersCar],
      ),
    );
    await assert.rejects(
      as(db, office, (tx) => tx.query("update public.vehicle_licenses set policy_id = $1 where id = $2", [othersPolicy, lic])),
      detail(/another customer or vehicle/),
    );
  });

  test("renewed only through the new license, once; cancelled needs a reason and stays", async () => {
    const old = await addVehicleLicense(office, { vehicle: await as(db, office, (tx) => one(tx, "insert into public.vehicles (customer_id, plate) values ($1, '1-1111-11') returning id", [cust])), expires: await day(-5) });
    await assert.rejects(
      as(db, office, (tx) => tx.query("update public.vehicle_licenses set status = 'renewed' where id = $1", [old])),
      detail(/renewed only by adding its new license/),
    );
    await assert.rejects(
      as(db, office, (tx) => tx.query("update public.vehicle_licenses set status = 'cancelled' where id = $1", [old])),
      /vehicle_licenses_cancel_has_reason/,
    );
    await as(db, office, (tx) => tx.query("update public.vehicle_licenses set status = 'cancelled', cancel_reason = 'انباعت' where id = $1", [old]));
    await assert.rejects(
      as(db, office, (tx) => tx.query("update public.vehicle_licenses set status = 'active' where id = $1", [old])),
      detail(/stays cancelled/),
    );
  });
});

describe("personal licenses", () => {
  test("only a personal license type", async () => {
    await addPersonal(office, { expires: await day(400) });
    await assert.rejects(addPersonal(office, { type: vehicleType, expires: await day(400) }), detail(/not a personal license/));
  });

  test("the state comes from the date (D-20)", async () => {
    const soon = await addPersonal(office, { expires: await day(2) });
    const gone = await addPersonal(office, { expires: await day(-1) });
    const rows = await as(db, office, (tx) =>
      tx
        .query("select id, state, days_left from public.personal_licenses_with_state where id = any($1::uuid[])", [[soon, gone]])
        .then((r) => Object.fromEntries(r.rows.map((x) => [x.id, [x.state, x.days_left]]))),
    );
    assert.deepEqual(rows[soon], ["expiring", 2]);
    assert.deepEqual(rows[gone], ["expired", -1]);
  });
});

describe("license numbers (D-28)", () => {
  let lic;
  before(async () => {
    lic = await addPersonal(office, { expires: await day(100) });
    await as(db, office, (tx) => tx.query("select public.set_license_number('personal', $1, $2)", [lic, "dl-٤٤٥٥٦٦"]));
  });

  test("stored encrypted, the last 4 readable, nothing plain anywhere", async () => {
    const row = (await db.query("select * from public.personal_licenses where id = $1", [lic])).rows[0];
    assert.equal(row.number_last4, "5566");
    assert.ok(!Buffer.from(row.number_enc).toString("latin1").includes("445566"));
    const audit = await one(db, "select new_data from public.audit_log where table_name = 'personal_licenses' and record_id = $1 order by at desc limit 1", [lic]);
    assert.equal(audit.number_enc, "[hidden]");
  });

  test("staff can't select the encrypted columns or write them directly", async () => {
    await assert.rejects(as(db, office, (tx) => tx.query("select number_enc from public.personal_licenses")), /permission denied/);
    await assert.rejects(
      as(db, office, (tx) => tx.query("update public.personal_licenses set number_last4 = '0000' where id = $1", [lic])),
      /permission denied/,
    );
  });

  test("reveal with sensitive is logged; without it, refused and logged too", async () => {
    const before = await one(db, "select count(*)::int from public.audit_log where action = 'reveal' and table_name = 'personal_licenses'");
    assert.deepEqual(await as(db, office, (tx) => one(tx, "select public.reveal_license_number('personal', $1)", [lic])), {
      ok: true,
      number: "DL445566",
    });
    assert.deepEqual(await as(db, noSensitive, (tx) => one(tx, "select public.reveal_license_number('personal', $1)", [lic])), {
      ok: false,
      code: "forbidden",
    });
    const after = await one(db, "select count(*)::int from public.audit_log where action = 'reveal' and table_name = 'personal_licenses'");
    assert.equal(after, before + 2);
  });

  test("followup reads licenses but can't set a number", async () => {
    assert.ok((await as(db, followup, (tx) => one(tx, "select count(*)::int from public.personal_licenses_with_state"))) > 0);
    await assert.rejects(
      as(db, followup, (tx) => tx.query("select public.set_license_number('personal', $1, '123456')", [lic])),
      detail(/not allowed/),
    );
  });
});

describe("rights and links", () => {
  test("delete is refused; settings adds types, office can't", async () => {
    const any = await one(db, "select id from public.personal_licenses limit 1");
    await assert.rejects(asService(db, (tx) => tx.query("delete from public.personal_licenses where id = $1", [any])), /permission denied|not allowed/);
    await assert.rejects(as(db, office, (tx) => tx.query("insert into public.license_types (name, kind) values ('رخصة سلاح', 'personal')")), /row-level security/);
  });

  test("A's paper_refs and documents now point at real licenses only", async () => {
    await assert.rejects(
      db.query("insert into public.documents (vehicle_license_id, storage_path, file_name, mime, size_bytes) values (gen_random_uuid(), 'x/y.pdf', 'y.pdf', 'application/pdf', 1)"),
      /documents_vehicle_license_fk/,
    );
  });
});

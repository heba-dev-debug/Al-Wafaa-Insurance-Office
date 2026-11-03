// 1.4: vehicles and properties, each written once (D-38), plates normalized for search (D-34).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, office, followup, custA, custB;

before(async () => {
  db = await freshDb();
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  const add = (name) => as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ($1) returning id", [name]));
  custA = await add("مالك أول");
  custB = await add("مالك ثاني");
});

const addVehicle = (who, customer, plate, extra = {}) =>
  as(db, who, (tx) =>
    one(
      tx,
      "insert into public.vehicles (customer_id, plate, make, model, year, chassis_no) values ($1, $2, $3, $4, $5, $6) returning id",
      [customer, plate, extra.make ?? null, extra.model ?? null, extra.year ?? null, extra.chassis ?? null],
    ),
  );
const vehicle = (id) => db.query("select * from public.vehicles where id = $1", [id]).then((r) => r.rows[0]);

describe("vehicles", () => {
  test("the plate keeps how it was written, and a digits-only copy for search", async () => {
    const v = await vehicle(await addVehicle(office, custA, " ٧-٤٥٢١-٩٥ ", { make: "Kia", model: "Picanto", year: 2019 }));
    assert.equal(v.plate, "٧-٤٥٢١-٩٥");
    assert.equal(v.plate_norm, "7452195");
  });

  test("searching 7452195 finds 7-4521-95, and part of the plate finds it too", async () => {
    const exact = await as(db, office, (tx) =>
      one(tx, "select count(*)::int from public.vehicles where plate_norm = public.normalize_plate($1)", ["7452195"]),
    );
    assert.equal(exact, 1);
    const part = await as(db, office, (tx) => one(tx, "select count(*)::int from public.vehicles where plate_norm like '%' || $1 || '%'", ["4521"]));
    assert.equal(part, 1);
  });

  test("the same plate can't be an active car twice, in any spelling (D-38)", async () => {
    await assert.rejects(addVehicle(office, custB, "7 4521 95"), /vehicles_plate_key/);
  });

  test("a plate with no digits is refused", async () => {
    await assert.rejects(addVehicle(office, custA, "بدون"), /vehicles_plate_has_digits/);
  });

  test("chassis numbers are tidied, checked, and unique", async () => {
    const v = await vehicle(await addVehicle(office, custA, "5-2210-91", { chassis: "kna-ba 2412 5t" }));
    assert.equal(v.chassis_no, "KNABA24125T");
    await assert.rejects(addVehicle(office, custB, "1-1111-11", { chassis: "KNABA24125T" }), /vehicles_chassis_key/);
    await assert.rejects(addVehicle(office, custB, "2-2222-22", { chassis: "ab" }), /check constraint/);
  });

  test("a sold car moves to its new owner, and the audit log keeps the old one", async () => {
    const id = await addVehicle(office, custA, "9-1187-94");
    await as(db, office, (tx) => tx.query("update public.vehicles set customer_id = $1 where id = $2", [custB, id]));
    assert.equal((await vehicle(id)).customer_id, custB);
    const old = await one(
      db,
      "select old_data ->> 'customer_id' from public.audit_log where table_name = 'vehicles' and record_id = $1 and action = 'update'",
      [id],
    );
    assert.equal(old, custA);
  });

  test("once archived, the plate is free for a new record", async () => {
    const id = await addVehicle(office, custA, "3-3333-33");
    await as(db, office, (tx) => tx.query("select public.archive_record('public.vehicles', $1, 'انكتبت غلط')", [id]));
    await addVehicle(office, custB, "3-3333-33");
  });

  test("followup reads cars but can't add or change them; delete is refused for everyone", async () => {
    const id = await addVehicle(office, custA, "4-4444-44");
    const n = await as(db, followup, (tx) => one(tx, "select count(*)::int from public.vehicles where id = $1", [id]));
    assert.equal(n, 1);
    await assert.rejects(addVehicle(followup, custA, "6-6666-66"), /row-level security/);
    await assert.rejects(asService(db, (tx) => tx.query("delete from public.vehicles where id = $1", [id])), /permission denied|not allowed/);
  });

  test("plate_norm can't be set by the request", async () => {
    await assert.rejects(
      as(db, office, (tx) => tx.query("insert into public.vehicles (customer_id, plate, plate_norm) values ($1, '8-8888-88', '1')", [custA])),
      /permission denied|generated column|non-DEFAULT value/,
    );
  });
});

describe("properties", () => {
  const addProperty = (who, kind, address, area) =>
    as(db, who, (tx) =>
      one(tx, "insert into public.properties (customer_id, kind, address, area) values ($1, $2, $3, $4) returning id", [
        custA,
        kind,
        address,
        area,
      ]),
    );

  test("a property needs an address or an area", async () => {
    await addProperty(office, "shop", null, "رام الله، البالوع");
    await addProperty(office, "house", "شارع الإرسال، عمارة 4", null);
    await assert.rejects(addProperty(office, "land", "  ", null), /properties_has_place/);
  });

  test("only the known kinds", async () => {
    await assert.rejects(addProperty(office, "castle", "مكان", null), /check constraint/);
  });

  test("followup reads but can't add; every insert is in the audit log", async () => {
    await assert.rejects(addProperty(followup, "shop", "مكان", null), /row-level security/);
    const seen = await as(db, followup, (tx) => one(tx, "select count(*)::int from public.properties"));
    assert.ok(seen >= 2);
    const logged = await one(db, "select count(*)::int from public.audit_log where table_name = 'properties' and action = 'insert'");
    assert.equal(logged, seen);
  });
});

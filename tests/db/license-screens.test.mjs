// 4.9: save_license(), cancel_license(), license_list(), license_stats(), license_detail().

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, ids;

const call = (who, sql, params) => as(db, who, (tx) => one(tx, sql, params));
const save = (who, p) => call(who, "select public.save_license($1::jsonb)", [JSON.stringify(p)]);
const cancel = (who, kind, id, reason) => call(who, "select public.cancel_license($1, $2, $3)", [kind, id, reason]);
const detail = (who, kind, id) => call(who, "select public.license_detail($1, $2)", [kind, id]);
const list = (who, kind, args = {}) =>
  as(db, who, (tx) =>
    tx
      .query("select * from public.license_list($1, $2, $3, 1, 50)", [kind, args.q ?? null, args.state ?? "all"])
      .then((r) => r.rows),
  );
const status = (table, id) => one(db, `select status from public.${table} where id = $1`, [id]);

let plates = 0;
async function newVehicle(customer = ids.customer) {
  plates += 1;
  return call(office, "insert into public.vehicles (customer_id, plate) values ($1, $2) returning id", [customer, `5-${2200 + plates}-91`]);
}

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.driving = await one(tx, "insert into public.license_types (name, kind) values ('رخصة سواقة', 'personal') returning id");
    ids.vehicleType = await one(tx, "insert into public.license_types (name, kind) values ('ترخيص سنوي', 'vehicle') returning id");
  });
  await as(db, office, async (tx) => {
    ids.customer = await one(tx, "insert into public.customers (full_name) values ('خالد منصور') returning id");
    ids.other = await one(tx, "insert into public.customers (full_name) values ('رنا سعيد') returning id");
  });
});

describe("vehicle licenses", () => {
  test("added with its number encrypted, only the last 4 readable", async () => {
    const vehicle = await newVehicle();
    const res = await save(office, { kind: "vehicle", customer_id: ids.customer, vehicle_id: vehicle, expires_on: "2027-10-25", number: "AB-12-4410" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(await one(db, "select number_last4 from public.vehicle_licenses where id = $1", [res.id]), "4410");
    assert.notEqual(await one(db, "select number_enc from public.vehicle_licenses where id = $1", [res.id]), null);
  });

  test("one live license per vehicle: a second one says to renew", async () => {
    const vehicle = await newVehicle();
    await save(office, { kind: "vehicle", customer_id: ids.customer, vehicle_id: vehicle, expires_on: "2027-01-01" });
    const res = await save(office, { kind: "vehicle", customer_id: ids.customer, vehicle_id: vehicle, expires_on: "2028-01-01" });
    assert.equal(res.field, "vehicle");
  });

  test("renewing: a new license on the same vehicle, the old one renewed, the number carried over", async () => {
    const vehicle = await newVehicle();
    const old = await save(office, { kind: "vehicle", customer_id: ids.customer, vehicle_id: vehicle, expires_on: "2026-12-01", number: "99887766" });
    const res = await save(office, { kind: "vehicle", renewed_from_id: old.id, customer_id: ids.other, expires_on: "2027-12-01" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(await status("vehicle_licenses", old.id), "renewed");
    const row = await one(db, "select row_to_json(l) from public.vehicle_licenses l where id = $1", [res.id]);
    assert.equal(row.vehicle_id, vehicle);
    assert.equal(row.customer_id, ids.customer, "the customer comes from the old license");
    assert.equal(row.number_last4, "7766");
    assert.equal((await save(office, { kind: "vehicle", renewed_from_id: old.id, expires_on: "2028-12-01" })).code, "already_renewed");
  });

  test("a renewal has to end after the old one", async () => {
    const vehicle = await newVehicle();
    const old = await save(office, { kind: "vehicle", customer_id: ids.customer, vehicle_id: vehicle, expires_on: "2027-06-01" });
    assert.equal((await save(office, { kind: "vehicle", renewed_from_id: old.id, expires_on: "2027-05-01" })).field, "expires_on");
    assert.equal(await status("vehicle_licenses", old.id), "active");
  });

  test("«مجددة» by hand, without a new license, is still refused", async () => {
    const vehicle = await newVehicle();
    const old = await save(office, { kind: "vehicle", customer_id: ids.customer, vehicle_id: vehicle, expires_on: "2027-06-01" });
    await assert.rejects(as(db, office, (tx) => tx.query("update public.vehicle_licenses set status = 'renewed' where id = $1", [old.id])), /invalid_input/);
  });

  test("another customer's vehicle is refused; followup can't add", async () => {
    const theirs = await newVehicle(ids.other);
    assert.equal((await save(office, { kind: "vehicle", customer_id: ids.customer, vehicle_id: theirs, expires_on: "2027-01-01" })).field, "vehicle");
    assert.equal((await save(followup, { kind: "vehicle", customer_id: ids.customer, vehicle_id: theirs, expires_on: "2027-01-01" })).code, "forbidden");
  });
});

describe("personal licenses", () => {
  test("added with its type and class; a vehicle license type is refused", async () => {
    const res = await save(office, { kind: "personal", customer_id: ids.customer, type_id: ids.driving, category: "B", expires_on: "2030-01-01" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal((await save(office, { kind: "personal", customer_id: ids.customer, type_id: ids.vehicleType, expires_on: "2030-01-01" })).field, "type_id");
  });

  test("renewed and cancelled", async () => {
    const old = await save(office, { kind: "personal", customer_id: ids.other, type_id: ids.driving, expires_on: "2027-03-01" });
    const renewed = await save(office, { kind: "personal", renewed_from_id: old.id, type_id: ids.driving, expires_on: "2032-03-01" });
    assert.equal(renewed.ok, true, JSON.stringify(renewed));
    assert.equal(await status("personal_licenses", old.id), "renewed");
    assert.equal((await cancel(office, "personal", old.id, "سبب")).code, "already_renewed");
    assert.equal((await cancel(office, "personal", renewed.id, " ")).field, "reason");
    assert.equal((await cancel(office, "personal", renewed.id, "العميل سافر")).ok, true);
    assert.equal(await status("personal_licenses", renewed.id), "cancelled");
  });
});

describe("list, numbers and the page", () => {
  test("search by name, plate, or the last digits of the number; filter by state", async () => {
    const vehicle = await call(office, "insert into public.vehicles (customer_id, plate) values ($1, '3-9001-90') returning id", [ids.other]);
    const res = await save(office, { kind: "vehicle", customer_id: ids.other, vehicle_id: vehicle, expires_on: "2020-01-01", number: "55550217" });
    assert.deepEqual((await list(office, "vehicle", { q: "9001" })).map((r) => r.id), [res.id]);
    assert.deepEqual((await list(office, "vehicle", { q: "0217" })).map((r) => r.id), [res.id]);
    assert.ok((await list(office, "vehicle", { q: "سعيد" })).some((r) => r.id === res.id));
    assert.ok((await list(office, "vehicle", { state: "expired" })).every((r) => r.state === "expired"));
    assert.equal((await list(office, "personal", { q: "سواقة" })).length > 0, true);
  });

  test("the numbers above the list", async () => {
    const s = await as(db, office, (tx) => tx.query("select * from public.license_stats('vehicle')").then((r) => r.rows[0]));
    assert.ok(Number(s.expired) >= 1);
    assert.ok(Number(s.renewed_this_month) >= 1);
    assert.ok(Number(s.personal_total) >= 1);
  });

  test("the page: data, last 4 only, and the chain from any link; followup reads it", async () => {
    const vehicle = await newVehicle();
    const first = await save(office, { kind: "vehicle", customer_id: ids.customer, vehicle_id: vehicle, expires_on: "2026-12-10", number: "11112222" });
    const second = await save(office, { kind: "vehicle", renewed_from_id: first.id, expires_on: "2027-12-10" });
    const d = await detail(followup, "vehicle", first.id);
    assert.equal(d.status, "renewed");
    assert.equal(d.number_last4, "2222");
    assert.equal(JSON.stringify(d).includes("11112222"), false);
    assert.deepEqual(d.chain.map((c) => c.id), [second.id, first.id]);
    assert.equal(await detail(office, "vehicle", "00000000-0000-0000-0000-000000000000"), null);
  });
});

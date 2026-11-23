// 7.1: search_all() — one box for names, phones, plates, policies, licenses, payments and ledger
// pages; each kind only for whoever may see it.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, ids;

const search = (who, q) => as(db, who, (tx) => tx.query("select * from public.search_all($1)", [q]).then((r) => r.rows));
const kinds = (rows) => [...new Set(rows.map((r) => r.kind))].sort();

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.car = await one(tx, "insert into public.insurance_types (name, subject) values ('سيارة شامل', 'vehicle') returning id");
    ids.ledger = await one(tx, "insert into public.ledgers (kind, number) values ('receipts', 7) returning id");
  });
  await as(db, office, async (tx) => {
    ids.customer = await one(tx, "insert into public.customers (full_name) values ('محمد عودة') returning id");
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, '+970599123456', true)", [ids.customer]);
    ids.vehicle = await one(tx, "insert into public.vehicles (customer_id, plate, make) values ($1, '7-4521-95', 'Kia') returning id", [ids.customer]);
    ids.policy = await one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, vehicle_id, starts_on, expires_on, premium)
       values ('TK-2025-88140', $1, $2, $3, $4, '2025-10-19', '2026-10-19', 2600) returning id`,
      [ids.customer, ids.car, ids.company, ids.vehicle],
    );
    const lic = await one(tx, "select public.save_license($1::jsonb)", [
      JSON.stringify({ kind: "vehicle", customer_id: ids.customer, vehicle_id: ids.vehicle, expires_on: "2027-01-01", number: "55558812" }),
    ]);
    ids.license = lic.id;
    // The policy was inserted directly, so its receivable is added here (create_policy would make it).
    const receivable = await one(
      tx,
      "insert into public.receivables (customer_id, policy_id, description, amount, due_on) values ($1, $2, 'قسط', 2600, current_date) returning id",
      [ids.customer, ids.policy],
    );
    const pay = await one(
      tx,
      `select public.record_payment(p_customer => $1, p_amount => 600, p_currency => 'ILS', p_method => 'cash',
                                   p_allocations => $2::jsonb, p_paper_ref => $3::jsonb)`,
      [ids.customer, JSON.stringify([{ receivable_id: receivable, amount: "600" }]), JSON.stringify({ ledger_id: ids.ledger, page: 32, receipt_no: "4418" })],
    );
    ids.payment = pay.payment_id;
  });
});

describe("what it finds", () => {
  test("a name in any spelling, a phone, a customer number", async () => {
    assert.ok((await search(office, "محمد عوده")).some((r) => r.kind === "customer" && r.id === ids.customer));
    assert.ok((await search(office, "0599123456")).some((r) => r.kind === "customer" && r.id === ids.customer));
  });

  test("a plate in any form: the vehicle (opening its customer) and its license", async () => {
    const rows = await search(office, "7452195");
    const v = rows.find((r) => r.kind === "vehicle");
    assert.equal(v.id, ids.vehicle);
    assert.equal(v.target, ids.customer);
    assert.ok(rows.some((r) => r.kind === "vehicle_license" && r.id === ids.license));
  });

  test("a policy number in any form", async () => {
    assert.ok((await search(office, "tk 2025 88140")).some((r) => r.kind === "policy" && r.id === ids.policy));
  });

  test("a ledger page: «دفتر 7 ص 32» and «7/32»", async () => {
    for (const q of ["دفتر 7 ص 32", "7/32", "د٧ ص٣٢"]) {
      const l = (await search(office, q)).find((r) => r.kind === "ledger");
      assert.ok(l, q);
      assert.equal(l.target, ids.ledger);
      assert.equal(l.page, 32);
    }
  });

  test("a receipt number finds its payment", async () => {
    assert.ok((await search(office, "4418")).some((r) => r.kind === "payment" && r.id === ids.payment));
  });

  test("a name by its words: the father's name can be skipped", async () => {
    await as(db, office, (tx) => tx.query("insert into public.customers (full_name) values ('خالد يوسف حمدان'), ('خالد حمدان')"));
    const names = (await search(office, "خالد حمدان")).filter((r) => r.kind === "customer").map((r) => r.title);
    assert.deepEqual(names.sort(), ["خالد حمدان", "خالد يوسف حمدان"]);
  });

  test("a customer's name brings their payments, each with its date and receipt", async () => {
    const pay = (await search(office, "محمد عودة")).find((r) => r.kind === "payment" && r.id === ids.payment);
    assert.ok(pay);
    assert.match(pay.title, /ILS 600\.00 · \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
    assert.match(pay.subtitle, /محمد عودة · P-\d+ · سند 4418/);
  });

  test("nothing for an empty box; similar names all show (up to 15 customers)", async () => {
    assert.equal((await search(office, "  ")).length, 0);
    for (let i = 0; i < 17; i++) await as(db, office, (tx) => tx.query("insert into public.customers (full_name) values ($1)", [`محمد تجربة ${i}`]));
    const found = (await search(office, "محمد")).filter((r) => r.kind === "customer").length;
    assert.ok(found > 5 && found <= 15);
  });
});

describe("only what the person may see", () => {
  test("followup: customers and ledger pages (A's RLS lets followup read ledgers), never payments", async () => {
    const all = kinds([...(await search(followup, "7/32")), ...(await search(followup, "4418")), ...(await search(followup, "محمد عودة"))]);
    assert.ok(all.includes("customer"));
    assert.ok(all.includes("ledger"));
    assert.equal(all.includes("payment"), false);
  });

  test("not signed in: refused", async () => {
    await assert.rejects(search("anon", "محمد"), /permission denied/);
  });
});

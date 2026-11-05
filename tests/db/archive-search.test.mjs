// 5.6: the archive screen. Find a paper reference by ledger, page, receipt or customer, with
// the record it points at; and the ledgers with their counts.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, office, followup, noFinance, layla, ahmad, l7, l6, p1;

const search = (args, who = office) =>
  as(db, who, async (tx) => {
    const names = Object.keys(args);
    const { rows } = await tx.query(
      `select * from public.paper_ref_search(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")})`,
      Object.values(args),
    );
    return rows;
  });

const pay = (cust, amount, ledger, page, line, receipt) =>
  as(db, office, (tx) =>
    one(
      tx,
      `select public.record_payment(p_customer => $1, p_amount => $2, p_currency => 'ILS', p_method => 'cash',
         p_as_credit => true, p_paper_ref => $3)`,
      [cust, amount, JSON.stringify({ ledger_id: ledger, page, line, receipt_no: receipt })],
    ),
  );

before(async () => {
  db = await freshDb();
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  noFinance = await addStaff(db, { role: "office", revoked: ["finance"] });
  const addCustomer = (name) =>
    as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ($1) returning id", [name]));
  layla = await addCustomer("ليلى حمدان");
  ahmad = await addCustomer("أحمد خليل");
  const addLedger = (number, kind = "receipts") =>
    as(db, office, (tx) => one(tx, "insert into public.ledgers (kind, number) values ($1, $2) returning id", [kind, number]));
  l7 = await addLedger(7);
  l6 = await addLedger(6);
  await addLedger(3, "policies");

  p1 = (await pay(layla, "1250.00", l7, 32, 3, "4417")).payment_id;
  await pay(ahmad, "600.00", l7, 32, 4, "4418");
  await pay(ahmad, "300.00", l6, 12, null, "3301");
  // A receivable's paper line, and a customer's file card.
  const rec = await as(db, office, (tx) =>
    one(tx, "insert into public.receivables (customer_id, description, amount, due_on) values ($1, 'قسط', '2600', '2026-02-01') returning id", [layla]),
  );
  await as(db, office, (tx) => tx.query("insert into public.paper_refs (ledger_id, page, line, receivable_id) values ($1, 32, 1, $2)", [l7, rec]));
  await as(db, office, (tx) => tx.query("insert into public.paper_refs (ledger_id, page, customer_id) values ($1, 40, $2)", [l7, ahmad]));
});

describe("paper_ref_search", () => {
  test("a ledger page, in line order, with what each line points at", async () => {
    const rows = await search({ p_ledger: l7, p_page: 32 });
    assert.deepEqual(
      rows.map((r) => [r.line, r.receipt_no, r.kind, r.customer_name, r.amount]),
      [
        [1, null, "receivable", "ليلى حمدان", "2600.00"],
        [3, "4417", "payment", "ليلى حمدان", "1250.00"],
        [4, "4418", "payment", "أحمد خليل", "600.00"],
      ],
    );
    assert.equal(rows[0].total, 3);
    assert.equal(rows[1].record_id, p1);
    assert.match(rows[1].record_ref, /^P-\d+/);
    assert.equal(rows[1].ledger_number, 7);
  });

  test("a receipt number on its own, in Arabic digits too", async () => {
    const rows = await search({ p_receipt: "٣٣٠١" });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].ledger_number, 6);
    assert.equal(rows[0].page, 12);
  });

  test("by customer name (Arabic letters folded) or number, across ledgers", async () => {
    const byName = await search({ p_customer: "احمد" });
    assert.deepEqual(byName.map((r) => [r.ledger_number, r.page]).sort(), [[6, 12], [7, 32], [7, 40]]);
    const number = await one(db, "select number from public.customers where id = $1", [layla]);
    assert.equal((await search({ p_customer: number.toLowerCase() })).length, 2);
  });

  test("filters add up; no filter at all finds nothing", async () => {
    assert.equal((await search({ p_ledger: l7, p_customer: "ليلى" })).length, 2);
    assert.equal((await search({})).length, 0);
  });

  test("pages of results", async () => {
    const rows = await search({ p_ledger: l7, p_page_size: 2, p_page_no: 2 });
    assert.equal(rows.length, 2);
    assert.equal(rows[0].total, 4);
  });

  test("without finance, the payment's amount and customer stay hidden, the paper line shows", async () => {
    const rows = await search({ p_ledger: l7, p_page: 32 }, noFinance);
    assert.equal(rows.length, 3);
    assert.ok(rows.every((r) => r.amount === null && r.customer_name === null));
  });

  test("followup reads the archive", async () => {
    assert.equal((await search({ p_ledger: l7, p_page: 32 }, followup)).length, 3);
  });
});

describe("ledger_list", () => {
  test("ledgers in use with their counts and last page", async () => {
    const { rows } = await as(db, office, (tx) => tx.query("select * from public.ledger_list()"));
    assert.deepEqual(
      rows.map((r) => [r.kind, r.number, Number(r.refs), r.last_page]),
      [
        ["policies", 3, 0, null],
        ["receipts", 7, 4, 40],
        ["receipts", 6, 1, 12],
      ],
    );
  });

  test("an archived ledger only with p_all", async () => {
    await as(db, office, (tx) => tx.query("update public.ledgers set archived_at = now(), archive_reason = 'خلص' where id = $1", [l6]));
    const { rows } = await as(db, office, (tx) => tx.query("select number from public.ledger_list()"));
    assert.ok(!rows.some((r) => r.number === 6));
    const all = await as(db, office, (tx) => tx.query("select number from public.ledger_list(true)"));
    assert.ok(all.rows.some((r) => r.number === 6));
  });
});

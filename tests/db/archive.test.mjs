// 1.8: ledgers, paper references (D-29) and files (D-30).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, office, followup, cust, ledger;

before(async () => {
  db = await freshDb();
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('صاحب الدفتر') returning id"));
  ledger = await addLedger(7);
});

function addLedger(number, who = office) {
  return as(db, who, (tx) =>
    one(tx, "insert into public.ledgers (kind, number, label, started_on) values ('receipts', $1, 'سندات قبض', '2026-01-01') returning id", [
      number,
    ]),
  );
}

const addRef = (fields, who = office) =>
  as(db, who, (tx) => {
    const names = Object.keys(fields);
    return one(
      tx,
      `insert into public.paper_refs (${names.join(", ")}) values (${names.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
      Object.values(fields),
    );
  });

const addReceivable = (amount) =>
  as(db, office, (tx) =>
    one(
      tx,
      "insert into public.receivables (customer_id, description, amount, due_on) values ($1, 'قسط', $2, '2026-02-01') returning id",
      [cust, amount],
    ),
  );

const pay = (args, who = office) =>
  as(db, who, async (tx) => {
    const names = Object.keys(args);
    const sql = `select public.record_payment(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")}) as r`;
    return one(tx, sql, Object.values(args).map((v) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v)));
  });

describe("ledgers", () => {
  test("the same ledger number can't be active twice for one kind", async () => {
    await assert.rejects(addLedger(7), /ledgers_number_key/);
  });

  test("followup reads ledgers but can't add them", async () => {
    assert.equal(await as(db, followup, (tx) => one(tx, "select count(*)::int from public.ledgers where id = $1", [ledger])), 1);
    await assert.rejects(addLedger(99, followup), /row-level security/);
  });
});

describe("paper references", () => {
  test("a receipt number is used once per ledger, in any digits", async () => {
    await addRef({ ledger_id: ledger, page: 32, receipt_no: "4419", customer_id: cust });
    await assert.rejects(addRef({ ledger_id: ledger, page: 33, receipt_no: " ٤٤١٩ ", customer_id: cust }), /duplicate_receipt/);
    const other = await addLedger(8);
    await addRef({ ledger_id: other, page: 1, receipt_no: "4419", customer_id: cust });
  });

  test("archived, its receipt number is free again", async () => {
    const id = await addRef({ ledger_id: ledger, page: 40, receipt_no: "5000", customer_id: cust });
    await as(db, office, (tx) => tx.query("select public.archive_record('public.paper_refs', $1, 'انكتب غلط')", [id]));
    await addRef({ ledger_id: ledger, page: 41, receipt_no: "5000", customer_id: cust });
  });

  test("points at exactly one record", async () => {
    await assert.rejects(addRef({ ledger_id: ledger, page: 2 }), /row-level security/);
    await assert.rejects(
      asService(db, (tx) => tx.query("insert into public.paper_refs (ledger_id, page) values ($1, 2)", [ledger])),
      /paper_refs_one_record/,
    );
    const rid = await addReceivable("10.00");
    await assert.rejects(addRef({ ledger_id: ledger, page: 2, customer_id: cust, receivable_id: rid }), /paper_refs_one_record/);
  });

  test("an archived ledger takes no new references", async () => {
    const old = await addLedger(20);
    await as(db, office, (tx) => tx.query("select public.archive_record('public.ledgers', $1, 'خلص')", [old]));
    await assert.rejects(addRef({ ledger_id: old, page: 1, customer_id: cust }), /invalid_input/);
  });

  test("searching by ledger and page finds what's on it", async () => {
    const n = await as(db, followup, (tx) => one(tx, "select count(*)::int from public.paper_refs where ledger_id = $1 and page = 32", [ledger]));
    assert.equal(n, 1);
  });
});

describe("record_payment with its receipt", () => {
  test("the payment and its paper reference are saved together", async () => {
    await addReceivable("300.00");
    const r = await pay({
      p_customer: cust,
      p_amount: "100.00",
      p_currency: "ILS",
      p_method: "cash",
      p_paper_ref: { ledger_id: ledger, page: 50, line: 3, receipt_no: "7001" },
    });
    const ref = await one(db, "select row_to_json(p) from public.paper_refs p where id = $1", [r.paper_ref_id]);
    assert.equal(ref.payment_id, r.payment_id);
    assert.equal(ref.receipt_no, "7001");
  });

  test("a used receipt is duplicate_receipt, in the preview too, and nothing is saved", async () => {
    const before = await one(db, "select count(*)::int from public.payments");
    const args = {
      p_customer: cust,
      p_amount: "10.00",
      p_currency: "ILS",
      p_method: "cash",
      p_paper_ref: { ledger_id: ledger, page: 51, receipt_no: "7001" },
    };
    await assert.rejects(pay({ ...args, p_preview: true }), /duplicate_receipt/);
    await assert.rejects(pay(args), /duplicate_receipt/);
    assert.equal(await one(db, "select count(*)::int from public.payments"), before);
  });
});

describe("documents", () => {
  test("added by the server; staff see a record's files only with that record's permission", async () => {
    const rid = await addReceivable("20.00");
    await asService(db, async (tx) => {
      await tx.query(
        "insert into public.documents (storage_path, file_name, mime, size_bytes, customer_id) values ('c/1.webp', 'هوية.webp', 'image/webp', 1000, $1)",
        [cust],
      );
      await tx.query(
        "insert into public.documents (storage_path, file_name, mime, size_bytes, receivable_id) values ('r/1.pdf', 'سند.pdf', 'application/pdf', 2000, $1)",
        [rid],
      );
    });
    assert.equal(await as(db, office, (tx) => one(tx, "select count(*)::int from public.documents")), 2);
    assert.equal(await as(db, followup, (tx) => one(tx, "select count(*)::int from public.documents")), 1);
  });

  test("only allowed file types and sizes, and no delete", async () => {
    await assert.rejects(
      asService(db, (tx) =>
        tx.query("insert into public.documents (storage_path, file_name, mime, size_bytes, customer_id) values ('x.exe', 'x.exe', 'application/x-msdownload', 10, $1)", [cust]),
      ),
      /check constraint/,
    );
    await assert.rejects(
      asService(db, (tx) =>
        tx.query("insert into public.documents (storage_path, file_name, mime, size_bytes, customer_id) values ('big.pdf', 'big.pdf', 'application/pdf', 20000000, $1)", [cust]),
      ),
      /check constraint/,
    );
    await assert.rejects(db.query("delete from public.documents"), /not allowed/);
  });

  test("staff can't add file rows directly; the server does after the upload", async () => {
    await assert.rejects(
      as(db, office, (tx) =>
        tx.query("insert into public.documents (storage_path, file_name, mime, size_bytes, customer_id) values ('c/2.webp', 'a.webp', 'image/webp', 10, $1)", [cust]),
      ),
      /permission denied/,
    );
  });
});

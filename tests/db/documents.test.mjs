// 5.7: attachments (D-30). Who may attach to which record, the row only for the record's own
// path, the list goes by the record's permission, and archiving instead of deleting.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, office, followup, noFinance, cust, archivedCust, payment, ref;

const canAttach = (who, kind, id) => as(db, who, (tx) => one(tx, "select public.can_attach($1, $2)", [kind, id]));

const add = (who, kind, id, { path = `${kind}/${id}/${randomUUID()}.webp`, mime = "image/webp", size = 1200, name = "سند.webp" } = {}) =>
  as(db, who, (tx) => one(tx, "select public.add_document($1, $2, $3, $4, $5, $6)", [kind, id, path, name, mime, size]));

const list = (who, kind, id) => as(db, who, async (tx) => (await tx.query("select * from public.document_list($1, $2)", [kind, id])).rows);

before(async () => {
  db = await freshDb();
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  noFinance = await addStaff(db, { role: "office", revoked: ["finance"] });
  cust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('صاحب الملفات') returning id"));
  archivedCust = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('مؤرشف') returning id"));
  await as(db, office, (tx) => tx.query("select public.archive_record('public.customers', $1, 'مكرر')", [archivedCust]));
  payment = (
    await as(db, office, (tx) =>
      one(tx, "select public.record_payment(p_customer => $1, p_amount => '50', p_currency => 'ILS', p_method => 'cash', p_as_credit => true)", [cust]),
    )
  ).payment_id;
  const ledger = await as(db, office, (tx) => one(tx, "insert into public.ledgers (kind, number) values ('receipts', 7) returning id"));
  ref = await as(db, office, (tx) => one(tx, "insert into public.paper_refs (ledger_id, page, customer_id) values ($1, 3, $2) returning id", [ledger, cust]));
});

describe("can_attach", () => {
  test("whoever may see the record, but not followup", async () => {
    assert.equal(await canAttach(office, "customer", cust), true);
    assert.equal(await canAttach(office, "payment", payment), true);
    assert.equal(await canAttach(office, "paper_ref", ref), true);
    assert.equal(await canAttach(followup, "customer", cust), false);
    assert.equal(await canAttach(followup, "paper_ref", ref), false);
    assert.equal(await canAttach(noFinance, "payment", payment), false);
  });

  test("not to an archived or missing record, an unknown kind, or tables that don't exist yet", async () => {
    assert.equal(await canAttach(office, "customer", archivedCust), false);
    assert.equal(await canAttach(office, "customer", randomUUID()), false);
    assert.equal(await canAttach(office, "rocket", cust), false);
    assert.equal(await canAttach(office, "policy", randomUUID()), false);
  });
});

describe("add_document", () => {
  test("saves the row with who added it, and the list shows it", async () => {
    const id = await add(office, "customer", cust, { name: "  هوية.webp  " });
    const rows = await list(office, "customer", cust);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, id);
    assert.equal(rows[0].file_name, "هوية.webp");
    assert.equal(rows[0].created_by_name, `Test ${office.username}`);
    assert.equal(await one(db, "select count(*)::int from public.audit_log where table_name = 'documents' and record_id = $1", [id]), 1);
  });

  test("the path must be this record's own", async () => {
    await assert.rejects(add(office, "customer", cust, { path: `customer/${archivedCust}/${randomUUID()}.webp` }), /invalid_input/);
    await assert.rejects(add(office, "customer", cust, { path: `payment/${payment}/${randomUUID()}.webp` }), /invalid_input/);
    await assert.rejects(add(office, "customer", cust, { path: `customer/${cust}/../x.webp` }), /invalid_input/);
    await assert.rejects(add(office, "customer", cust, { path: `customer/${cust}/${randomUUID()}.exe` }), /invalid_input/);
  });

  test("only allowed types and sizes", async () => {
    await assert.rejects(add(office, "customer", cust, { mime: "text/html" }), /invalid_input/);
    await assert.rejects(add(office, "customer", cust, { size: 10485761 }), /invalid_input/);
    await assert.rejects(add(office, "customer", cust, { size: 0 }), /invalid_input/);
    await assert.rejects(add(office, "customer", cust, { name: "  " }), /invalid_input/);
  });

  test("followup and those without the record's permission can't", async () => {
    await assert.rejects(add(followup, "customer", cust), /forbidden/);
    await assert.rejects(add(noFinance, "payment", payment), /forbidden/);
    await assert.rejects(add(office, "customer", archivedCust), /forbidden/);
  });

  test("staff can't insert a row themselves", async () => {
    await assert.rejects(
      as(db, office, (tx) =>
        tx.query("insert into public.documents (storage_path, file_name, mime, size_bytes, customer_id) values ('x/y/z', 'a', 'image/png', 1, $1)", [cust]),
      ),
      /permission denied/,
    );
  });
});

describe("document_list", () => {
  test("a payment's files only for finance; followup sees a ledger page's photo", async () => {
    await add(office, "payment", payment);
    await add(office, "paper_ref", ref, { path: `paper_ref/${ref}/${randomUUID()}.jpg`, mime: "image/jpeg" });
    assert.equal((await list(office, "payment", payment)).length, 1);
    assert.equal((await list(noFinance, "payment", payment)).length, 0);
    assert.equal((await list(followup, "paper_ref", ref)).length, 1);
  });

  test("an archived file leaves the list and stays in the table", async () => {
    const [doc] = await list(office, "payment", payment);
    assert.equal(await as(db, office, (tx) => one(tx, "select public.archive_record('public.documents', $1, 'غلط')", [doc.id])), true);
    assert.equal((await list(office, "payment", payment)).length, 0);
    assert.equal(await one(db, "select count(*)::int from public.documents where id = $1 and archived_at is not null", [doc.id]), 1);
    await assert.rejects(db.query("delete from public.documents where id = $1", [doc.id]), /delete|archive|forbid/i);
  });
});

// 22/11/2026: a dinar or dollar amount is never imported as shekels
// (20261122090000_import_currency_guard.sql). The office's ledger has no currency column.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, importer;

// The ledger's own columns (DATA-IMPORT.md 2), no currency column.
const LEDGER = { "الأسم للمؤمن": "name", المبلغ: "premium", "تاريخ الدفعة": "notes", الهاتف: "phone" };

async function check(rows, mapping = LEDGER) {
  const job = await as(db, importer, (tx) =>
    one(
      tx,
      `insert into public.import_jobs (file_name, file_sha256, file_size, mapping, totals)
       values ('ledger.xlsx', $1, 100, $2, $3) returning id`,
      ["c".repeat(64), mapping, { rows: rows.length }],
    ),
  );
  for (const [i, raw] of rows.entries()) {
    await as(db, importer, (tx) => tx.query("insert into public.import_rows (job_id, row_no, raw) values ($1, $2, $3)", [job, i + 2, raw]));
  }
  await as(db, importer, (tx) => one(tx, "select public.import_validate($1, 0, 500)", [job]));
  return (await db.query("select id, row_no, status, parsed, issues from public.import_rows where job_id = $1 order by row_no", [job])).rows;
}

const currencyIssue = (r) => r.issues.find((i) => i.field === "currency");

before(async () => {
  db = await freshDb();
  importer = await addStaff(db, { role: "office", extra: ["import"] });
});

describe("the currency of a ledger row", () => {
  test("«1500 دينار» in the amount is a dinar debt, said as a warning", async () => {
    const [r] = await check([{ "الأسم للمؤمن": "زبون الدينار", المبلغ: "1500 دينار" }]);
    assert.equal(r.parsed.currency, "JOD");
    assert.equal(r.parsed.due, "1500.00");
    assert.equal(currencyIssue(r).level, "warning");
    assert.equal(r.status, "valid");
  });

  test("$ and دولار in the amount are dollars", async () => {
    const [a, b] = await check([
      { "الأسم للمؤمن": "زبون أول", المبلغ: "$200" },
      { "الأسم للمؤمن": "زبون ثاني", المبلغ: "300 دولار" },
    ]);
    assert.equal(a.parsed.currency, "USD");
    assert.equal(b.parsed.currency, "USD");
  });

  test("a plain number with «دينار» in the name cell stops for a person", async () => {
    const [r] = await check([{ "الأسم للمؤمن": "زبون الملاحظة 1596ص4 باقي عليه دينار", المبلغ: "1600" }]);
    assert.equal(r.status, "error");
    assert.equal(currencyIssue(r).level, "error");
    assert.match(currencyIssue(r).message, /دينار/);
  });

  test("«دينار» in a notes column stops it too", async () => {
    const [r] = await check([{ "الأسم للمؤمن": "زبون الدفتر", المبلغ: "900", "تاريخ الدفعة": "دفع 100 دينار" }]);
    assert.equal(r.status, "error");
  });

  test("two currencies in the amount cell stop for a person", async () => {
    const [r] = await check([{ "الأسم للمؤمن": "زبون العملتين", المبلغ: "500 دينار 200 شيكل" }]);
    assert.equal(r.status, "error");
  });

  test("a person's choice of currency stands, and the row is checked again", async () => {
    const [r] = await check([{ "الأسم للمؤمن": "زبون التصحيح دينار", المبلغ: "700" }]);
    assert.equal(r.status, "error");
    const res = await as(db, importer, (tx) => one(tx, "select public.import_fix_row($1, $2)", [r.id, { currency: "دينار" }]));
    assert.equal(res.parsed.currency, "JOD");
    assert.equal(res.status, "valid");
  });

  test("a shekel row with no currency word anywhere stays shekels, with no issue", async () => {
    const [r] = await check([{ "الأسم للمؤمن": "زبون الشيكل", المبلغ: "1,250" }]);
    assert.equal(r.parsed.currency, "ILS");
    assert.equal(currencyIssue(r), undefined);
    assert.equal(r.status, "valid");
  });

  test("the currency column against the amount cell: a person decides", async () => {
    const [r] = await check([{ الاسم: "زبون العمود", المبلغ: "400 دينار", العملة: "شيكل" }], {
      الاسم: "name",
      المبلغ: "premium",
      العملة: "currency",
    });
    assert.equal(r.status, "error");
  });

  test("the file's money totals count the dinar row as dinars", async () => {
    const rows = await check([
      { "الأسم للمؤمن": "زبون أ", المبلغ: "100" },
      { "الأسم للمؤمن": "زبون ب", المبلغ: "250 دينار" },
    ]);
    const sums = await one(db, "select sums from public.import_jobs where id = (select job_id from public.import_rows where id = $1)", [rows[0].id]);
    assert.equal(sums.by_currency.ILS.due, "100.00");
    assert.equal(sums.by_currency.JOD.due, "250.00");
  });
});

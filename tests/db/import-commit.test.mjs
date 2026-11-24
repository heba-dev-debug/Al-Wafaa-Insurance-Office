// 8.6: the import's commit and reconciliation (DATA-IMPORT.md 3, 5, 6). Each row all or nothing,
// a failing row doesn't stop the rest, the money goes through the money tables' own checks, and
// the job is 'done' only when the counts and sums agree.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, importer, ids;

const MAPPING = {
  الاسم: "name",
  جوال: "phone",
  "رقم السيارة": "plate",
  النوع: "insurance_type",
  الشركة: "company",
  "رقم البوليصة": "policy_number",
  ينتهي: "expires_on",
  المطلوب: "premium",
  المدفوع: "paid",
};

// Names have no digits: a digit in the name cell starts the notes (20261115120000_import_ledger.sql).
const arabicLetters = (n) => [...String(n)].map((d) => "ابتثجحخدذر"[d]).join("");

let seq = 0;
const row = (over = {}) => {
  seq += 1;
  return {
    الاسم: `زبون تجريبي ${arabicLetters(seq)}`,
    جوال: `0598${String(100000 + seq).slice(-6)}`,
    "رقم السيارة": `8-${String(10000 + seq).slice(-4)}-91`,
    النوع: "سيارة شامل",
    الشركة: "التكافل",
    "رقم البوليصة": `IM-${seq}`,
    ينتهي: "01/09/2027",
    المطلوب: "1000",
    المدفوع: "400",
    ...over,
  };
};

async function reviewedJob(rows, who = owner, mapping = MAPPING) {
  const job = await as(db, who, (tx) =>
    one(
      tx,
      `insert into public.import_jobs (file_name, file_sha256, file_size, mapping, totals, balance_date)
       values ('office.xlsx', $1, 100, $2, $3, '2026-10-31') returning id`,
      ["d".repeat(64), mapping, { rows: rows.length }],
    ),
  );
  for (const [i, raw] of rows.entries()) {
    await as(db, who, (tx) => tx.query("insert into public.import_rows (job_id, row_no, raw) values ($1, $2, $3)", [job, i + 2, raw]));
  }
  await as(db, who, (tx) => tx.query("select public.import_validate($1, 0, 1000)", [job]));
  return job;
}

async function commit(job, who = owner) {
  await as(db, who, (tx) => tx.query("select public.import_commit_start($1)", [job]));
  let after = 0;
  for (;;) {
    const res = await as(db, who, (tx) => one(tx, "select public.import_commit_rows($1, $2, 2)", [job, after]));
    after = res.last_row;
    if (res.done) break;
  }
  return as(db, who, (tx) => one(tx, "select public.import_commit_finish($1)", [job]));
}

const rowsOf = async (job) =>
  (await db.query("select id, row_no, status, created_ids, issues from public.import_rows where job_id = $1 order by row_no", [job])).rows;

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner", mfa: false });
  importer = await addStaff(db, { role: "office", extra: ["import"] });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.car = await one(tx, "insert into public.insurance_types (name, subject) values ('سيارة شامل', 'vehicle') returning id");
  });
});

describe("a whole file", () => {
  let job, result, rs;

  before(async () => {
    const shared = "0598999111";
    job = await reviewedJob([
      row({ جوال: shared }),
      row({ جوال: shared, الاسم: "نفس الزبون" }),
      row({ المدفوع: "1000" }),
      row({ المطلوب: "", المدفوع: "" }),
    ]);
    result = await commit(job);
    rs = await rowsOf(job);
  });

  test("every row is imported and the job is done, by the manager", async () => {
    assert.ok(rs.every((r) => r.status === "imported"), JSON.stringify(rs.map((r) => r.issues)));
    assert.equal(result.ok, true, JSON.stringify(result));
    const j = await one(db, "select row_to_json(j) from public.import_jobs j where id = $1", [job]);
    assert.equal(j.status, "done");
    assert.equal(j.committed_by, owner.staffId);
  });

  test("two rows with one phone are one new customer, with two cars and two policies", async () => {
    assert.equal(rs[0].created_ids.customer_id, rs[1].created_ids.customer_id);
    assert.notEqual(rs[0].created_ids.vehicle_id, rs[1].created_ids.vehicle_id);
    assert.equal(result.counts.customers_new, 3);
    assert.equal(result.counts.policies, 4);
    const phones = await one(db, "select count(*)::int from public.customer_phones where customer_id = $1", [rs[0].created_ids.customer_id]);
    assert.equal(phones, 1);
  });

  test("the money: a receivable for what is owed, a payment for what was paid, before today", async () => {
    const rec = await one(db, "select row_to_json(r) from public.receivable_balances r where id = $1", [rs[0].created_ids.receivable_id]);
    assert.equal(rec.amount, 1000);
    assert.equal(rec.paid, 400);
    assert.equal(rec.remaining, 600);
    const pay = await one(db, "select row_to_json(p) from public.payments p where id = $1", [rs[0].created_ids.payment_id]);
    assert.equal(pay.note, "رصيد منقول من Excel");
    assert.equal(pay.method, "cash");
    assert.equal(pay.import_row_id, rs[0].id);
    assert.ok(new Date(pay.paid_at) < new Date(Date.now() - 86_400_000));
    // A policy without a premium: no receivable.
    assert.equal(rs[3].created_ids.receivable_id, null);
  });

  test("the reconciliation: Excel = system, to the agora", async () => {
    assert.deepEqual(result.money.ILS.due, { excel: "3000.00", left_out: "0.00", corrected: "0.00", system: "3000.00", difference: "0.00" });
    assert.deepEqual(result.money.ILS.paid, { excel: "1800.00", left_out: "0.00", corrected: "0.00", system: "1800.00", difference: "0.00" });
    assert.equal(result.money.ILS.remaining.system, "1200.00");
    assert.equal(result.counts.read, 4);
  });

  test("a done import doesn't change", async () => {
    await assert.rejects(as(db, owner, (tx) => tx.query("select public.import_commit_start($1)", [job])), /invalid_input/);
    await assert.rejects(
      as(db, owner, (tx) => tx.query("update public.import_jobs set archived_at = now(), archive_reason = 'x' where id = $1", [job])),
      /closed/,
    );
  });
});

describe("decisions and failures", () => {
  test("skipped rows are left out and counted; merge uses the chosen customer", async () => {
    const existing = await as(db, owner, async (tx) => {
      const id = await one(tx, "insert into public.customers (full_name) values ('زبون موجود') returning id");
      await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, '+970598000222', true)", [id]);
      return id;
    });
    const job = await reviewedJob([row({ جوال: "0598000222" }), row({ جوال: "059" })]);
    const [dup, bad] = await rowsOf(job);
    await as(db, owner, async (tx) => {
      await tx.query("select public.import_resolve_row($1, $2)", [dup.id, `merge:${existing}`]);
      await tx.query("select public.import_resolve_row($1, 'skip')", [bad.id]);
    });
    const result = await commit(job);
    assert.equal(result.ok, true, JSON.stringify(result));
    const rs = await rowsOf(job);
    assert.equal(rs[0].created_ids.customer_id, existing);
    assert.equal(rs[0].created_ids.new_customer, false);
    assert.equal(rs[1].status, "excluded");
    assert.equal(result.counts.excluded, 1);
    assert.equal(result.money.ILS.due.left_out, "1000.00");
    assert.equal(result.money.ILS.due.difference, "0.00");
  });

  test("a row that fails is undone and marked, the rest go on", async () => {
    // Another customer already has this car: the check can't see it coming from the file's own rows.
    const job = await reviewedJob([row({ "رقم السيارة": "5-5555-55" }), row({ "رقم السيارة": "5-5555-55", جوال: "0598777666" }), row()]);
    const before = await one(db, "select count(*)::int from public.customers");
    const rs0 = await rowsOf(job);
    // The second row has the same car: the check flags nothing (it's not in the system yet).
    assert.equal(rs0[1].status, "valid");
    const result = await commit(job);
    const rs = await rowsOf(job);
    assert.equal(rs[0].status, "imported");
    assert.equal(rs[1].status, "error");
    assert.equal(rs[1].issues.at(-1).message, "ما انحفظ وقت الاعتماد");
    assert.equal(rs[2].status, "imported");
    // The failed row's new customer was undone with it.
    assert.equal(await one(db, "select count(*)::int from public.customers"), before + 2);
    assert.equal(result.counts.rejected, 1);
    assert.equal(result.money.ILS.due.difference, "0.00");
    assert.equal(result.ok, true);
  });

  test("rows that still need a decision block the commit", async () => {
    const job = await reviewedJob([row()]);
    // 24/11: the database decides every row itself; a person can still take a decision back.
    await db.query("update public.import_rows set status = 'error', resolution = null where job_id = $1", [job]);
    await assert.rejects(as(db, owner, (tx) => tx.query("select public.import_commit_start($1)", [job])), /invalid_input/);
  });

  test("a bad phone doesn't stop the commit: imported without it (24/11)", async () => {
    const job = await reviewedJob([row({ جوال: "059" })]);
    await as(db, owner, (tx) => tx.query("select public.import_commit_start($1)", [job]));
  });

  test("money needs a balance date before today", async () => {
    const job = await reviewedJob([row()]);
    await as(db, owner, (tx) => tx.query("update public.import_jobs set balance_date = null where id = $1", [job]));
    await assert.rejects(as(db, owner, (tx) => tx.query("select public.import_commit_start($1)", [job])), /invalid_input/);
  });

  test("only the manager commits", async () => {
    const job = await reviewedJob([row()], importer);
    await assert.rejects(as(db, importer, (tx) => tx.query("select public.import_commit_start($1)", [job])), /forbidden/);
  });
});

// The office's receivables ledger (8.1): no policy, one amount owed, the ledger's date.
describe("an old receivables ledger", () => {
  const LEDGER = { الاسم: "name", التاريخ: "due_on", المبلغ: "premium", "عمود 5": "notes" };

  test("a customer with the name, the phone from the cell, the notes, and a receivable on the ledger's date", async () => {
    const job = await reviewedJob(
      [
        { الاسم: "مازن رياض الصالح 2210ص9+0598777666 واصل كاش", التاريخ: "15/03/2025", المبلغ: "2,450", "عمود 5": "دفتر 2021" },
        { الاسم: "مازن رياض الصالح ص40 0598777666", "عمود 5": "حساب قديم" },
        { الاسم: "سهى عادل النمر ص3" },
      ],
      owner,
      LEDGER,
    );
    const result = await commit(job);
    assert.equal(await one(db, "select status from public.import_jobs where id = $1", [job]), "done", JSON.stringify(result));
    const rs = await rowsOf(job);
    assert.ok(rs.every((r) => r.status === "imported"), JSON.stringify(rs.map((r) => r.issues)));

    const cust = rs[0].created_ids.customer_id;
    assert.equal(rs[1].created_ids.customer_id, cust, "the same phone in the file is the same customer");
    const c = (await db.query("select full_name, notes from public.customers where id = $1", [cust])).rows[0];
    assert.equal(c.full_name, "مازن رياض الصالح");
    assert.equal(
      c.notes,
      ["2210ص9+0598777666 واصل كاش", "آخر دفعة: 15/03/2025", "دفعات أقدم: دفتر 2021", "ص40 0598777666", "دفعات أقدم: حساب قديم"].join("\n"),
    );
    assert.deepEqual(
      (await db.query("select phone from public.customer_phones where customer_id = $1", [cust])).rows.map((r) => r.phone),
      ["+970598777666"],
    );
    const rec = (await db.query("select amount, due_on::text, description from public.receivables where import_row_id = $1", [rs[0].id])).rows[0];
    assert.deepEqual(rec, { amount: "2450.00", due_on: "2025-03-15", description: "رصيد منقول من Excel" });

    const lone = rs[2].created_ids.customer_id;
    assert.equal((await db.query("select count(*)::int as n from public.customer_phones where customer_id = $1", [lone])).rows[0].n, 0);
    assert.equal((await db.query("select count(*)::int as n from public.receivables where customer_id = $1", [lone])).rows[0].n, 0);
  });
});

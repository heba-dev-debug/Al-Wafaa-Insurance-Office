// D-47: the ledger imported again every day (20261122100000_import_daily_update.sql). Rows that
// didn't change are left out, a customer from an earlier import is updated (not made again), the
// money moves only by the difference, a drop is a payment only when the manager says so, and the
// reconciliation checks every updated customer.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner;

const LEDGER = { "الأسم للمؤمن": "name", المبلغ: "premium", الهاتف: "phone", ملاحظة: "notes" };

async function job(rows, file) {
  const id = await as(db, owner, (tx) =>
    one(
      tx,
      `insert into public.import_jobs (file_name, file_sha256, file_size, mapping, totals, balance_date)
       values ($1, $2, 100, $3, $4, public.today_hebron() - 1) returning id`,
      [file, "e".repeat(64), LEDGER, { rows: rows.length }],
    ),
  );
  for (const [i, raw] of rows.entries()) {
    await as(db, owner, (tx) => tx.query("insert into public.import_rows (job_id, row_no, raw) values ($1, $2, $3)", [id, i + 2, raw]));
  }
  await as(db, owner, (tx) => tx.query("select public.import_validate($1, 0, 1000)", [id]));
  return id;
}

async function commit(id) {
  await as(db, owner, (tx) => tx.query("select public.import_commit_start($1)", [id]));
  let after = 0;
  for (;;) {
    const res = await as(db, owner, (tx) => one(tx, "select public.import_commit_rows($1, $2, 500)", [id, after]));
    after = res.last_row;
    if (res.done) break;
  }
  return as(db, owner, (tx) => one(tx, "select public.import_commit_finish($1)", [id]));
}

const rowsOf = async (id) =>
  (await db.query("select id, row_no, status, resolution, parsed, issues, created_ids from public.import_rows where job_id = $1 order by row_no", [id])).rows;
const owes = (name, cur = "ILS") =>
  one(
    db,
    `select coalesce(sum(rb.remaining), 0)::text from public.receivable_balances rb join public.customers c on c.id = rb.customer_id
     where c.full_name = $1 and rb.currency = $2`,
    [name, cur],
  );
const customersNamed = (name) => one(db, "select count(*)::int from public.customers where full_name = $1", [name]);

const DAY1 = [
  { "الأسم للمؤمن": "سامي الأول", المبلغ: "1000" },
  { "الأسم للمؤمن": "رامي الثاني", المبلغ: "500", الهاتف: "0599111001" },
  { "الأسم للمؤمن": "هاني الثالث", المبلغ: "300" },
  { "الأسم للمؤمن": "باسل الرابع", المبلغ: "200 دينار" },
];

let day1, day2, day2rows;

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner", mfa: false });
  day1 = await job(DAY1, "كشف 1.xlsx");
  const r = await commit(day1);
  assert.equal(r.ok, true, JSON.stringify(r));

  day2 = await job(
    [
      { "الأسم للمؤمن": "سامي الأول", المبلغ: "1000" }, // unchanged
      { "الأسم للمؤمن": "رامي الثاني", المبلغ: "800", الهاتف: "0599111001 / 0569222002" }, // up 300, a new phone
      { "الأسم للمؤمن": "هاني الثالث", المبلغ: "100", ملاحظة: "دفع كاش" }, // down 200
      { "الأسم للمؤمن": "باسل الرابع", المبلغ: "200 دينار", ملاحظة: "اتصل" }, // same money, a new note
      { "الأسم للمؤمن": "زبون جديد اليوم", المبلغ: "450" }, // new
    ],
    "كشف 2.xlsx",
  );
  day2rows = await rowsOf(day2);
});

describe("checking the updated ledger", () => {
  test("the unchanged row is left out on its own", () => {
    const r = day2rows[0];
    assert.equal(r.parsed.unchanged, true);
    assert.equal(r.resolution, "skip");
    assert.match(r.issues.at(-1).message, /ما تغيّر/);
  });

  test("an amount that went up is an update with the difference, ready", () => {
    const r = day2rows[1];
    assert.equal(r.status, "valid");
    assert.equal(r.parsed.update.delta, "300.00");
    assert.equal(r.parsed.match, undefined);
  });

  test("an amount that went down waits for the manager", () => {
    const r = day2rows[2];
    assert.equal(r.status, "conflict");
    assert.equal(r.parsed.update.delta, "-200.00");
  });

  test("the commit refuses until the drop is decided", async () => {
    await assert.rejects(as(db, owner, (tx) => tx.query("select public.import_commit_start($1)", [day2])), (e) => /need a decision/.test(e.detail));
  });

  test("pay is only for a drop; clearing the unchanged row's skip is refused", async () => {
    await assert.rejects(as(db, owner, (tx) => tx.query("select public.import_resolve_row($1, 'pay')", [day2rows[1].id])), (e) => /pay is for/.test(e.detail));
    await assert.rejects(as(db, owner, (tx) => tx.query("select public.import_resolve_row($1, null)", [day2rows[0].id])), (e) => /imported before/.test(e.detail));
  });
});

describe("committing the update", () => {
  let res;
  before(async () => {
    await as(db, owner, (tx) => tx.query("select public.import_resolve_row($1, 'pay')", [day2rows[2].id]));
    // Checking again keeps the decision.
    await as(db, owner, (tx) => tx.query("select public.import_validate($1, 0, 1000)", [day2]));
    res = await commit(day2);
  });

  test("the reconciliation agrees", () => {
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.counts.unchanged, 1);
    assert.equal(res.counts.updated, 3);
    assert.equal(res.counts.customers_new, 1);
    assert.deepEqual(res.updates.mismatches, []);
  });

  test("nobody is made twice", async () => {
    for (const n of ["سامي الأول", "رامي الثاني", "هاني الثالث", "باسل الرابع", "زبون جديد اليوم"]) {
      assert.equal(await customersNamed(n), 1, n);
    }
  });

  test("each customer owes what today's file says, in its currency", async () => {
    assert.equal(await owes("سامي الأول"), "1000.00");
    assert.equal(await owes("رامي الثاني"), "800.00");
    assert.equal(await owes("هاني الثالث"), "100.00");
    assert.equal(await owes("باسل الرابع", "JOD"), "200.00");
    assert.equal(await owes("زبون جديد اليوم"), "450.00");
  });

  test("the drop is a payment that says where it came from", async () => {
    const p = await one(
      db,
      `select row_to_json(p) from public.payments p join public.customers c on c.id = p.customer_id where c.full_name = 'هاني الثالث'`,
    );
    assert.equal(p.amount, 200);
    assert.match(p.note, /كشف Excel/);
  });

  test("the new phone and the new note line are added", async () => {
    const phones = await one(
      db,
      `select array_agg(phone order by phone) from public.customer_phones p join public.customers c on c.id = p.customer_id where c.full_name = 'رامي الثاني'`,
    );
    assert.equal(phones.length, 2);
    const notes = await one(db, "select notes from public.customers where full_name = 'باسل الرابع'");
    assert.match(notes, /اتصل/);
  });
});

describe("a payment already recorded in the system", () => {
  test("isn't counted again when the file catches up", async () => {
    const cust = await one(db, "select id from public.customers where full_name = 'زبون جديد اليوم'");
    await as(db, owner, (tx) =>
      tx.query("select public.record_payment(p_customer => $1, p_amount => '150.00', p_currency => 'ILS', p_method => 'cash')", [cust]),
    );
    const day3 = await job([{ "الأسم للمؤمن": "زبون جديد اليوم", المبلغ: "300", ملاحظة: "دفع 150" }], "كشف 3.xlsx");
    const [r] = await rowsOf(day3);
    assert.equal(r.status, "valid");
    assert.equal(r.parsed.update.delta, "0.00");
    const res = await commit(day3);
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(await owes("زبون جديد اليوم"), "300.00");
  });
});

describe("two customers of the same name", () => {
  test("the one on the same row is taken; otherwise a person picks", async () => {
    const a = await job(
      [
        { "الأسم للمؤمن": "محمد المكرر", المبلغ: "100" },
        { "الأسم للمؤمن": "محمد المكرر", المبلغ: "200" },
      ],
      "كشف 4.xlsx",
    );
    // The second is the same name earlier in the file: a warning, both are new.
    assert.equal((await commit(a)).ok, true);
    const b = await job(
      [
        { "الأسم للمؤمن": "محمد المكرر", المبلغ: "150" },
        { "الأسم للمؤمن": "محمد المكرر", المبلغ: "200" },
        { "الأسم للمؤمن": "شخص ثاني", المبلغ: "1" },
        { "الأسم للمؤمن": "محمد المكرر", المبلغ: "999" },
      ],
      "كشف 5.xlsx",
    );
    const rows = await rowsOf(b);
    assert.equal(rows[0].parsed.update.delta, "50.00"); // row 2 last time
    assert.equal(rows[1].parsed.unchanged, true);
    assert.equal(rows[3].status, "duplicate"); // row 5: none of them was there
    assert.ok(rows[3].parsed.match.customer_id);
  });
});

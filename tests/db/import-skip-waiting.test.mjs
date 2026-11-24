// 24/11/2026: every row still waiting for a decision left out in one go
// (20261124090000_import_skip_waiting.sql), so the manager can commit the rest.

import assert from "node:assert/strict";
import { before, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, importer, followup;

const LEDGER = { "الأسم للمؤمن": "name", المبلغ: "premium", الهاتف: "phone" };

before(async () => {
  db = await freshDb();
  importer = await addStaff(db, { role: "office", extra: ["import"] });
  followup = await addStaff(db, { role: "followup", extra: ["import"] });
});

test("the waiting rows are skipped, the ready ones stay, and the commit can start", async () => {
  const job = await as(db, importer, (tx) =>
    one(
      tx,
      `insert into public.import_jobs (file_name, file_sha256, file_size, mapping, totals)
       values ('ledger.xlsx', $1, 100, $2, $3) returning id`,
      ["d".repeat(64), LEDGER, { rows: 3 }],
    ),
  );
  const raws = [{ "الأسم للمؤمن": "زبون جاهز", المبلغ: "100" }, { المبلغ: "200" }, { "الأسم للمؤمن": "زبون ثاني", المبلغ: "كلام" }];
  for (const [i, raw] of raws.entries()) {
    await as(db, importer, (tx) => tx.query("insert into public.import_rows (job_id, row_no, raw) values ($1, $2, $3)", [job, i + 2, raw]));
  }
  await as(db, importer, (tx) => one(tx, "select public.import_validate($1, 0, 500)", [job]));
  // Since 20261124110000 the database decides these rows itself; put them back as a person left
  // them, for the button that leaves out whatever still waits.
  await db.query("update public.import_rows set status = 'error', resolution = null where job_id = $1 and row_no > 2", [job]);

  await assert.rejects(as(db, followup, (tx) => one(tx, "select public.import_skip_waiting($1)", [job])), /forbidden/);

  const n = await as(db, importer, (tx) => one(tx, "select public.import_skip_waiting($1)", [job]));
  assert.equal(n, 2);
  const rows = (await db.query("select row_no, status, resolution from public.import_rows where job_id = $1 order by row_no", [job])).rows;
  assert.deepEqual(
    rows.map((r) => [r.row_no, r.status, r.resolution]),
    [
      [2, "valid", null],
      [3, "error", "skip"],
      [4, "error", "skip"],
    ],
  );
  const waiting = await db.query(
    `select count(*)::int as n from public.import_rows where job_id = $1 and resolution is distinct from 'skip'
       and status in ('error','pending','conflict','duplicate')`,
    [job],
  );
  assert.equal(waiting.rows[0].n, 0);
});

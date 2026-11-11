// 7.6: log_export() — every export in the audit log, only with the export permission.

import assert from "node:assert/strict";
import { before, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office;

const log = (who, report, format) =>
  as(db, who, (tx) => one(tx, "select public.log_export($1, $2, $3::jsonb, 12)", [report, format, JSON.stringify({ from: "2026-11-01" })]));

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
});

test("the owner's export lands in the audit log: who, what, the filters, the rows", async () => {
  assert.equal(await log(owner, "payments", "xlsx"), true);
  const row = await one(db, "select row_to_json(a) from public.audit_log a where action = 'export' order by id desc limit 1");
  assert.equal(row.table_name, "report_payments");
  assert.equal(row.staff_id, owner.staffId);
  assert.equal(row.new_data.format, "xlsx");
  assert.equal(row.new_data.rows, 12);
  assert.equal(row.new_data.filters.from, "2026-11-01");
});

test("without the export permission: nothing logged, false", async () => {
  const before = Number(await one(db, "select count(*) from public.audit_log where action = 'export'"));
  assert.equal(await log(office, "payments", "pdf"), false);
  assert.equal(Number(await one(db, "select count(*) from public.audit_log where action = 'export'")), before);
});

test("a bad format or name is refused", async () => {
  assert.equal(await log(owner, "payments", "csv"), false);
  assert.equal(await log(owner, "x; drop", "pdf"), false);
});

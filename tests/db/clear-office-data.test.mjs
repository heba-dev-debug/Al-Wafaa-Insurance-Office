// scripts/clear-office-data.sql (the owner's full wipe before a fresh import): it refuses as
// committed (NO), and with YES it clears the office's data, keeps staff, settings and the saved
// column mappings, restarts the numbering, and writes one line in the audit log.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

const script = readFileSync(join(import.meta.dirname, "..", "..", "scripts", "clear-office-data.sql"), "utf8");
const confirmed = script.replace("set_config('app.confirm_wipe', 'NO', true)", "set_config('app.confirm_wipe', 'YES', true)");

let db, owner, office;
const count = async (table) => Number(await one(db, `select count(*) from public.${table}`));

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  await as(db, owner, async (tx) => {
    const company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    const health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
    const c = await one(tx, "insert into public.customers (full_name) values ('عميل للمسح') returning id");
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, '+970599000111', true)", [c]);
    await tx.query(
      `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium)
       values ('WIPE-1', $1, $2, $3, public.today_hebron() - 10, public.today_hebron() + 300, 0)`,
      [c, health, company],
    );
    await tx.query("insert into public.receivables (customer_id, description, amount, due_on) values ($1, 'قسط', '300.00', public.today_hebron())", [c]);
    await tx.query("select public.record_payment(p_customer => $1, p_amount => '100.00', p_currency => 'ILS', p_method => 'cash', p_paid_at => $2)", [
      c,
      new Date(Date.now() + 10_000).toISOString(),
    ]);
    await tx.query("insert into public.column_mappings (name, fingerprint, mapping) values ('كشف الذمم', 'الاسم|المبلغ', '{}')");
  });
  // A committed import, as on the live database (this is what makes clear-test-data.sql refuse).
  // (Straight in, past the import's own triggers: only its end state matters here.)
  await db.transaction(async (tx) => {
    await tx.exec("set local session_replication_role = replica");
    await tx.query(
      `insert into public.import_jobs (file_name, file_sha256, file_size, status, committed_at, committed_by)
       values ('ledger.xlsx', repeat('a', 64), 100, 'done', now(), $1)`,
      [owner.staffId],
    );
  });
});

describe("clear-office-data.sql", () => {
  test("as committed (NO) it refuses and changes nothing", async () => {
    await assert.rejects(db.exec(script), /not confirmed/);
    await db.exec("rollback"); // the script's own transaction stops on the error, as on the server
    assert.equal(await count("customers"), 1);
    assert.equal(await count("payments"), 1);
  });

  test("with YES: the office's data is gone, numbering restarts, the rest stays, the wipe is in the audit log", async () => {
    await db.exec(confirmed);
    for (const t of ["customers", "customer_phones", "policies", "receivables", "payments", "payment_allocations", "import_jobs"]) {
      assert.equal(await count(t), 0, t);
    }
    assert.equal(await count("staff"), 2);
    assert.equal(await count("insurance_companies"), 1);
    assert.equal(await count("column_mappings"), 1);
    assert.equal(await count("office_settings"), 1);
    const line = await one(db, "select row_to_json(a) from public.audit_log a where reason like 'مسح كل بيانات المكتب%'");
    assert.equal(line.new_data.customers, 1);
    assert.equal(line.new_data.payments, 1);
    // Numbering starts again, and the delete guard is back on.
    const c = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('أول عميل جديد') returning number"));
    assert.match(c, /^C-0*1$/);
    await assert.rejects(db.query("delete from public.customers"), /./);
  });
});

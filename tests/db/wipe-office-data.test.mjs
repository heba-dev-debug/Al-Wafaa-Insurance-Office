// wipe_counts() and wipe_office_data(): the wipe from the import page. Only the import permission
// (never followup), only with the exact sentence; a copy is kept in wipe_backup, the numbering
// restarts, the rest stays, and the audit log has the line.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

const SENTENCE = "امسح كل البيانات";
let db, owner, office, followup;
const count = async (table) => Number(await one(db, `select count(*) from ${table}`));
const wipe = (who, sentence) => as(db, who, (tx) => one(tx, "select public.wipe_office_data($1)", [sentence]));

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  await as(db, owner, async (tx) => {
    await tx.query("insert into public.insurance_companies (name) values ('التكافل')");
    await tx.query("insert into public.referral_sources (name) values ('إعلان')");
    const c = await one(tx, "insert into public.customers (full_name) values ('عميل للمسح') returning id");
    await tx.query("insert into public.receivables (customer_id, description, amount, due_on) values ($1, 'قسط', '300.00', public.today_hebron())", [c]);
    await tx.query("select public.record_payment(p_customer => $1, p_amount => '100.00', p_currency => 'ILS', p_method => 'cash', p_paid_at => $2)", [
      c,
      new Date(Date.now() + 10_000).toISOString(),
    ]);
  });
});

describe("who and the sentence", () => {
  test("the counts before: for import, not for staff without it or followup", async () => {
    const c = await as(db, owner, (tx) => one(tx, "select public.wipe_counts()"));
    assert.equal(c.customers, 1);
    assert.equal(c.payments, 1);
    assert.equal(c.receivables, 1);
    await assert.rejects(as(db, office, (tx) => one(tx, "select public.wipe_counts()")), /forbidden/);
    await assert.rejects(as(db, followup, (tx) => one(tx, "select public.wipe_counts()")), /forbidden/);
  });

  test("office without import, followup even with it, and anon: refused, nothing changes", async () => {
    await assert.rejects(wipe(office, SENTENCE), /forbidden/);
    await db.query("update public.staff set extra_permissions = '{import}' where id = $1", [followup.staffId]);
    await assert.rejects(wipe(followup, SENTENCE), /forbidden/);
    await assert.rejects(wipe("anon", SENTENCE), /permission denied/);
    assert.equal(await count("public.customers"), 1);
  });

  test("a wrong or missing sentence: refused, nothing changes", async () => {
    await assert.rejects(wipe(owner, "امسح"), /invalid_input/);
    await assert.rejects(wipe(owner, null), /invalid_input/);
    assert.equal(await count("public.payments"), 1);
  });
});

describe("the wipe", () => {
  test("an office employee given import can wipe: data gone, copy kept, rest stays, numbering restarts, audit line", async () => {
    await db.query("update public.staff set extra_permissions = '{import}' where id = $1", [office.staffId]);
    const counts = await wipe(office, SENTENCE);
    assert.equal(counts.customers, 1);
    for (const t of ["customers", "receivables", "payments", "payment_allocations", "import_jobs"]) {
      assert.equal(await count(`public.${t}`), 0, t);
    }
    // The copy, private.
    assert.equal(await count("wipe_backup.customers"), 1);
    assert.equal(await count("wipe_backup.payments"), 1);
    assert.equal((await one(db, "select counts from wipe_backup.wipe_info")).payments, 1);
    await assert.rejects(as(db, owner, (tx) => tx.query("select * from wipe_backup.customers")), /permission denied/);
    // What stays.
    assert.equal(await count("public.staff"), 3);
    assert.equal(await count("public.insurance_companies"), 1);
    assert.equal(await count("public.referral_sources"), 1);
    const line = await one(db, "select row_to_json(a) from public.audit_log a where reason like 'مسح كل بيانات المكتب من الموقع%'");
    assert.equal(line.staff_id, office.staffId);
    assert.equal(line.new_data.customers, 1);
    // Numbering again from 1, and the delete guard is back.
    const c = await as(db, owner, (tx) => one(tx, "insert into public.customers (full_name) values ('أول عميل') returning number"));
    assert.match(c, /^C-0*1$/);
    await assert.rejects(db.query("delete from public.customers"), /./);
  });

  test("a second wipe replaces the copy with its own", async () => {
    await wipe(owner, SENTENCE);
    assert.equal(await count("wipe_backup.customers"), 1);
    assert.equal(await one(db, "select full_name from wipe_backup.customers"), "أول عميل");
  });
});

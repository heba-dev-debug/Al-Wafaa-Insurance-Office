// 1.10: audit_log and audit_trigger (D-17).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, auditor;

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  auditor = await addStaff(db, { role: "followup", extra: ["audit"] });
  // A sample table with the trigger, hiding one column (like an encrypted ID number).
  await db.exec(`
    create table public.sample (
      id uuid primary key default gen_random_uuid(),
      title text,
      secret text,
      updated_at timestamptz,
      updated_by uuid,
      archived_at timestamptz,
      archive_reason text
    );
    create trigger audit after insert or update on public.sample
      for each row execute function public.audit_trigger('secret');
    grant select, insert, update on public.sample to authenticated;
  `);
});

const lastEntry = (id) =>
  db.query("select * from public.audit_log where record_id = $1 order by id desc limit 1", [id]).then((r) => r.rows[0]);

describe("every change is written down", () => {
  test("insert: the new values and who did it", async () => {
    const id = await as(db, office, (tx) => one(tx, "insert into public.sample (title) values ('أول') returning id"));
    const e = await lastEntry(id);
    assert.equal(e.action, "insert");
    assert.equal(e.table_name, "sample");
    assert.equal(e.new_data.title, "أول");
    assert.equal(e.old_data, null);
    assert.equal(e.staff_id, office.staffId);
  });

  test("update: before, after, and only the fields that changed", async () => {
    const id = await one(db, "insert into public.sample (title) values ('قبل') returning id");
    await as(db, office, (tx) => tx.query("update public.sample set title = 'بعد', updated_at = now() where id = $1", [id]));
    const e = await lastEntry(id);
    assert.equal(e.action, "update");
    assert.equal(e.old_data.title, "قبل");
    assert.equal(e.new_data.title, "بعد");
    assert.deepEqual(e.changed_fields, ["title"]);
  });

  test("an update that changes nothing isn't logged", async () => {
    const id = await one(db, "insert into public.sample (title) values ('x') returning id");
    const before = await one(db, "select count(*)::int from public.audit_log where record_id = $1", [id]);
    await db.query("update public.sample set title = 'x', updated_at = now() where id = $1", [id]);
    assert.equal(await one(db, "select count(*)::int from public.audit_log where record_id = $1", [id]), before);
  });

  test("archiving is its own action, with the reason", async () => {
    const id = await one(db, "insert into public.sample (title) values ('y') returning id");
    await db.query("update public.sample set archived_at = now(), archive_reason = 'مكرر' where id = $1", [id]);
    const e = await lastEntry(id);
    assert.equal(e.action, "archive");
    assert.equal(e.reason, "مكرر");
  });

  test("a reason set for the transaction is kept", async () => {
    const id = await one(db, "insert into public.sample (title) values ('z') returning id");
    await db.transaction(async (tx) => {
      await tx.query("select set_config('app.reason', 'تصحيح اسم حسب الهوية', true)");
      await tx.query("update public.sample set title = 'zz' where id = $1", [id]);
    });
    assert.equal((await lastEntry(id)).reason, "تصحيح اسم حسب الهوية");
  });

  test("hidden columns show that they changed, never their value (D-28)", async () => {
    const id = await one(db, "insert into public.sample (title, secret) values ('s', '123456789') returning id");
    assert.equal((await lastEntry(id)).new_data.secret, "[hidden]");
    await db.query("update public.sample set secret = '987654321' where id = $1", [id]);
    const e = await lastEntry(id);
    assert.deepEqual(e.changed_fields, ["secret"]);
    assert.equal(e.old_data.secret, "[hidden]");
    assert.equal(e.new_data.secret, "[hidden]");
    assert.ok(!JSON.stringify(e).includes("987654321"));
  });
});

describe("append-only (D-17)", () => {
  test("nobody updates, deletes or empties it: not the owner, not the secret key, not the database owner", async () => {
    await one(db, "insert into public.sample (title) values ('keep') returning id");
    await assert.rejects(as(db, owner, (tx) => tx.query("update public.audit_log set reason = 'x'")), /permission denied/);
    await assert.rejects(as(db, owner, (tx) => tx.query("delete from public.audit_log")), /permission denied/);
    await assert.rejects(asService(db, (tx) => tx.query("delete from public.audit_log")), /permission denied/);
    await assert.rejects(db.query("update public.audit_log set reason = 'x'"), /not allowed/);
    await assert.rejects(db.query("delete from public.audit_log"), /not allowed/);
    await assert.rejects(db.query("truncate public.audit_log"), /not allowed/);
  });

  test("nobody writes to it directly, only the trigger does", async () => {
    await assert.rejects(
      as(db, owner, (tx) => tx.query("insert into public.audit_log (table_name, action) values ('x', 'insert')")),
      /permission denied/,
    );
  });
});

describe("who reads it", () => {
  test("the audit permission reads it", async () => {
    assert.ok((await as(db, owner, (tx) => one(tx, "select count(*)::int from public.audit_log"))) > 0);
    assert.ok((await as(db, auditor, (tx) => one(tx, "select count(*)::int from public.audit_log"))) > 0);
  });

  test("office staff see nothing, visitors are refused", async () => {
    assert.equal(await as(db, office, (tx) => one(tx, "select count(*)::int from public.audit_log")), 0);
    await assert.rejects(as(db, "anon", (tx) => tx.query("select * from public.audit_log")), /permission denied/);
  });
});

describe("events that aren't row changes", () => {
  test("the server logs a sign-in with the secret key", async () => {
    await asService(db, (tx) =>
      tx.query("select public.audit_event('login', 'staff', $1, null, '{\"success\": true}', $1)", [office.staffId]),
    );
    const e = (await db.query("select * from public.audit_log where action = 'login' order by id desc limit 1")).rows[0];
    assert.equal(e.staff_id, office.staffId);
    assert.equal(e.new_data.success, true);
  });

  test("staff can't write events themselves", async () => {
    await assert.rejects(
      as(db, owner, (tx) => tx.query("select public.audit_event('export', 'customers')")),
      /permission denied/,
    );
  });
});

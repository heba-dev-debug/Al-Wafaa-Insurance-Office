// 1.12: setup_data_table, archive instead of delete (D-16), and the stamps on every row.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, followup;

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  // A data table the way B's and A's later migrations will write them.
  await db.exec(`
    create table public.things (
      id uuid primary key default gen_random_uuid(),
      title text not null,
      created_at timestamptz not null default now(),
      created_by uuid references public.staff (id),
      updated_at timestamptz,
      updated_by uuid references public.staff (id),
      archived_at timestamptz,
      archived_by uuid references public.staff (id),
      archive_reason text
    );
    select public.setup_data_table('public.things');
    create policy things_select on public.things for select to authenticated using (public.has_permission('customers'));
    create policy things_write on public.things for insert to authenticated
      with check (public.has_permission('customers') and public.staff_role() <> 'followup');
    create policy things_update on public.things for update to authenticated
      using (public.has_permission('customers') and public.staff_role() <> 'followup');
    grant select, insert, update on public.things to authenticated;
    grant select, insert, update on public.things to service_role;
  `);
});

const newThing = (who, title = "شي") =>
  as(db, who, (tx) => one(tx, "insert into public.things (title) values ($1) returning id", [title]));
const row = (id) => db.query("select * from public.things where id = $1", [id]).then((r) => r.rows[0]);

describe("setup_data_table checks the table", () => {
  test("a table without the standard columns is refused", async () => {
    await db.exec("create table public.bare (id uuid primary key, title text)");
    await assert.rejects(db.query("select public.setup_data_table('public.bare')"), /missing standard columns: created_at/);
  });

  test("a hidden column that doesn't exist is refused", async () => {
    await assert.rejects(db.query("select public.setup_data_table('public.things', '{nope}')"), /no column/);
  });

  test("staff can't call it", async () => {
    await assert.rejects(as(db, owner, (tx) => tx.query("select public.setup_data_table('public.things')")), /permission denied/);
  });
});

describe("who and when (stamps)", () => {
  test("created_by is whoever is signed in, whatever the request says", async () => {
    const id = await as(db, office, (tx) =>
      one(tx, "insert into public.things (title, created_by, created_at) values ('x', $1, '2000-01-01') returning id", [owner.staffId]),
    );
    const r = await row(id);
    assert.equal(r.created_by, office.staffId);
    assert.ok(r.created_at.getFullYear() > 2000);
    assert.equal(r.updated_at, null);
  });

  test("updates stamp updated_at/by and can't rewrite created_*", async () => {
    const id = await newThing(office);
    await as(db, owner, (tx) =>
      tx.query("update public.things set title = 'y', created_by = $2 where id = $1", [id, followup.staffId]),
    );
    const r = await row(id);
    assert.equal(r.created_by, office.staffId);
    assert.equal(r.updated_by, owner.staffId);
    assert.ok(r.updated_at);
  });

  test("the server with the secret key may say which staff member it acts for", async () => {
    const id = await asService(db, (tx) =>
      one(tx, "insert into public.things (title, created_by) values ('import', $1) returning id", [office.staffId]),
    );
    assert.equal((await row(id)).created_by, office.staffId);
  });
});

describe("no delete, archive instead (D-16)", () => {
  test("delete is refused for staff, the secret key, and even the database owner", async () => {
    const id = await newThing(owner);
    await assert.rejects(as(db, owner, (tx) => tx.query("delete from public.things where id = $1", [id])), /permission denied/);
    await assert.rejects(asService(db, (tx) => tx.query("delete from public.things where id = $1", [id])), /permission denied/);
    await assert.rejects(db.query("delete from public.things where id = $1", [id]), /archive the record instead/);
    await assert.rejects(db.query("truncate public.things"), /archive the record instead/);
    assert.ok(await row(id));
  });

  test("archive_record archives with a reason, and logs it", async () => {
    const id = await newThing(office);
    assert.equal(await as(db, office, (tx) => one(tx, "select public.archive_record('public.things', $1, 'مكرر')", [id])), true);
    const r = await row(id);
    assert.ok(r.archived_at);
    assert.equal(r.archived_by, office.staffId);
    assert.equal(r.archive_reason, "مكرر");
    const e = (await db.query("select * from public.audit_log where record_id = $1 order by id desc limit 1", [id])).rows[0];
    assert.equal(e.action, "archive");
    assert.equal(e.reason, "مكرر");
    assert.equal(e.staff_id, office.staffId);
  });

  test("no reason, no archive", async () => {
    const id = await newThing(office);
    await assert.rejects(as(db, office, (tx) => tx.query("select public.archive_record('public.things', $1, '  ')", [id])), /reason is required/);
    await assert.rejects(
      as(db, office, (tx) => tx.query("update public.things set archived_at = now() where id = $1", [id])),
      /things_archive_needs_reason/,
    );
  });

  test("archiving twice keeps the first time and reason", async () => {
    const id = await newThing(office);
    await as(db, office, (tx) => tx.query("select public.archive_record('public.things', $1, 'أول سبب')", [id]));
    assert.equal(await as(db, owner, (tx) => one(tx, "select public.archive_record('public.things', $1, 'ثاني')", [id])), false);
    await as(db, owner, (tx) => tx.query("update public.things set archive_reason = 'تغيير' where id = $1", [id]));
    const r = await row(id);
    assert.equal(r.archive_reason, "أول سبب");
    assert.equal(r.archived_by, office.staffId);
  });

  test("the table's RLS decides who may archive", async () => {
    const id = await newThing(office);
    assert.equal(await as(db, followup, (tx) => one(tx, "select public.archive_record('public.things', $1, 'لا')", [id])), false);
    assert.equal((await row(id)).archived_at, null);
  });

  test("visitors can't call archive_record", async () => {
    await assert.rejects(
      as(db, "anon", (tx) => tx.query("select public.archive_record('public.things', gen_random_uuid(), 'x')")),
      /permission denied/,
    );
  });
});

describe("the 1.1 tables follow the pattern", () => {
  test("staff: changes are logged, delete is refused", async () => {
    await as(db, owner, (tx) => tx.query("update public.staff set name = 'اسم معدّل' where id = $1", [office.staffId]));
    const e = (await db.query("select * from public.audit_log where record_id = $1 order by id desc limit 1", [office.staffId])).rows[0];
    assert.equal(e.action, "update");
    assert.deepEqual(e.changed_fields, ["name"]);
    assert.equal(e.staff_id, owner.staffId);
    await assert.rejects(db.query("delete from public.staff where id = $1", [office.staffId]), /archive the record instead/);
  });

  test("office settings: changes are logged with who made them", async () => {
    await as(db, owner, (tx) => tx.query("update public.office_settings set monthly_message_cap = 2000"));
    const e = (await db.query("select * from public.audit_log where table_name = 'office_settings' order by id desc limit 1")).rows[0];
    assert.deepEqual(e.changed_fields, ["monthly_message_cap"]);
    assert.equal(e.old_data.monthly_message_cap, 3000);
    assert.equal(e.new_data.monthly_message_cap, 2000);
    assert.equal(await one(db, "select updated_by from public.office_settings"), owner.staffId);
  });

  test("an archived staff member can't do anything", async () => {
    const leaving = await addStaff(db, { role: "office" });
    await as(db, owner, (tx) => tx.query("select public.archive_record('public.staff', $1, 'ترك العمل')", [leaving.staffId]));
    assert.deepEqual(await as(db, leaving, (tx) => one(tx, "select public.my_permissions()")), []);
  });
});

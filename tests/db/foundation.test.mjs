// 1.1: office settings, staff, and permissions (D-24, D-25, D-26).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db;
let owner, office, followup, noSensitive, extraAudit, inactive, ownerNoMfa;

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  noSensitive = await addStaff(db, { role: "office", revoked: ["sensitive"] });
  extraAudit = await addStaff(db, { role: "followup", extra: ["audit"] });
  inactive = await addStaff(db, { role: "office", active: false });
  ownerNoMfa = { ...(await addStaff(db, { role: "owner" })), aal: "aal1" };
});

const perms = (who) => as(db, who, (tx) => one(tx, "select public.my_permissions()"));
const can = (who, p) => as(db, who, (tx) => one(tx, "select public.has_permission($1)", [p]));

describe("roles give the permissions in D-24", () => {
  test("owner has every permission", async () => {
    const all = await one(db, "select public.all_permissions()");
    assert.deepEqual([...(await perms(owner))].sort(), [...all].sort());
  });

  test("office has the daily work, not settings, staff, audit or corrections", async () => {
    assert.deepEqual(await perms(office), [
      "archive", "customers", "finance", "followup", "licenses", "policies", "reports", "sensitive",
    ]);
  });

  test("followup has follow-up, and reads customers, policies and licenses (1.6)", async () => {
    assert.deepEqual(await perms(followup), ["customers", "followup", "licenses", "policies"]);
    assert.equal(await can(followup, "finance"), false);
  });

  test("a permission can be taken from one person", async () => {
    assert.equal(await can(noSensitive, "sensitive"), false);
    assert.equal(await can(noSensitive, "finance"), true);
  });

  test("a permission can be added for one person", async () => {
    assert.equal(await can(extraAudit, "audit"), true);
  });

  test("taking a permission from the owner does nothing", async () => {
    const o = await addStaff(db, { role: "owner", revoked: ["finance"] });
    assert.equal(await can(o, "finance"), true);
  });

  test("a typo in a permission name is an error, not a silent no", async () => {
    await assert.rejects(can(owner, "finanse"), /unknown permission/);
  });

  test("unknown permission names can't be stored", async () => {
    await assert.rejects(addStaff(db, { role: "office", extra: ["everything"] }), /check constraint/);
  });
});

describe("who counts as staff", () => {
  test("a deactivated account has no permissions", async () => {
    assert.deepEqual(await perms(inactive), []);
    assert.equal(await as(db, inactive, (tx) => one(tx, "select public.current_staff_id()")), null);
  });

  test("the manager without the two-step code in this session has nothing (D-26)", async () => {
    assert.deepEqual(await perms(ownerNoMfa), []);
    assert.deepEqual([...(await perms({ ...ownerNoMfa, aal: "aal2" }))].length, 15);
  });

  test("a manager can be saved without the two-step code (D-26 changed), and then needs only the password", async () => {
    const boss = await addStaff(db, { role: "owner", mfa: false });
    assert.equal([...(await perms(boss))].length, 15);
  });

  test("a visitor has nothing and can't even call has_permission", async () => {
    await assert.rejects(as(db, "anon", (tx) => one(tx, "select public.has_permission('customers')")), /permission denied/);
  });
});

describe("staff table (RLS)", () => {
  test("a staff member sees only their own row", async () => {
    const rows = await as(db, office, (tx) => tx.query("select id from public.staff"));
    assert.deepEqual(rows.rows.map((r) => r.id), [office.staffId]);
  });

  test("the owner sees everyone", async () => {
    const n = await as(db, owner, (tx) => one(tx, "select count(*)::int from public.staff"));
    assert.ok(n >= 7);
  });

  test("a visitor sees nothing", async () => {
    await assert.rejects(as(db, "anon", (tx) => tx.query("select * from public.staff")), /permission denied/);
  });

  test("a staff member can't give themselves permissions", async () => {
    const result = await as(db, office, (tx) =>
      tx.query("update public.staff set extra_permissions = '{audit}' where id = $1", [office.staffId]),
    );
    assert.equal(result.affectedRows, 0);
    assert.equal(await can(office, "audit"), false);
  });

  test("someone with the staff permission adds a staff member, but not a manager", async () => {
    const hr = await addStaff(db, { role: "office", extra: ["staff"] });
    await as(db, hr, (tx) =>
      tx.query("insert into public.staff (username, name, role) values ('new.office', 'موظفة جديدة', 'office')"),
    );
    await assert.rejects(
      as(db, hr, (tx) =>
        tx.query("insert into public.staff (username, name, role, mfa_required) values ('new.boss', 'مدير', 'owner', true)"),
      ),
      /row-level security/,
    );
  });

  test("user_id can only be set by the server", async () => {
    await assert.rejects(
      as(db, owner, (tx) => tx.query("update public.staff set user_id = null where id = $1", [office.staffId])),
      /permission denied/,
    );
  });

  test("usernames are unique and lowercase", async () => {
    await assert.rejects(
      db.query("insert into public.staff (username, name, role) values ($1, 'x y', 'office')", [office.username]),
      /duplicate key/,
    );
    await assert.rejects(db.query("insert into public.staff (username, name, role) values ('Ali', 'x y', 'office')"), /check/);
  });

  test("phones need the country code (D-13)", async () => {
    await assert.rejects(
      db.query("insert into public.staff (username, name, role, phone) values ('phone.test', 'x y', 'office', '0599123456')"),
      /check/,
    );
  });

  test("the last active manager can't be deactivated", async () => {
    const solo = await freshDb();
    const boss = await addStaff(solo, { role: "owner" });
    await assert.rejects(
      solo.query("update public.staff set is_active = false where id = $1", [boss.staffId]),
      /last active manager/,
    );
    await addStaff(solo, { role: "owner" });
    await solo.query("update public.staff set is_active = false where id = $1", [boss.staffId]);
  });
});

describe("office settings", () => {
  test("there is exactly one row, with the defaults", async () => {
    const { rows } = await db.query("select * from public.office_settings");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].sms_enabled, false);
    assert.equal(rows[0].default_currency, "ILS");
    assert.equal(rows[0].monthly_message_cap, 3000);
    await assert.rejects(db.query("insert into public.office_settings default values"), /duplicate key/);
  });

  test("every staff member reads them, a visitor doesn't", async () => {
    assert.equal(await as(db, followup, (tx) => one(tx, "select count(*)::int from public.office_settings")), 1);
    await assert.rejects(as(db, "anon", (tx) => tx.query("select * from public.office_settings")), /permission denied/);
  });

  test("only the settings permission changes them", async () => {
    const r = await as(db, office, (tx) => tx.query("update public.office_settings set monthly_message_cap = 1"));
    assert.equal(r.affectedRows, 0);
    const r2 = await as(db, owner, (tx) => tx.query("update public.office_settings set monthly_message_cap = 2500"));
    assert.equal(r2.affectedRows, 1);
  });

  test("the server (secret key) reads them", async () => {
    assert.equal(await asService(db, (tx) => one(tx, "select count(*)::int from public.office_settings")), 1);
  });
});

describe("closed by default", () => {
  test("a new table or function is unreachable until its migration grants it", async () => {
    await db.exec(`
      create table public.later_table (id int);
      create function public.later_function() returns int language sql as 'select 1';
    `);
    await assert.rejects(as(db, owner, (tx) => tx.query("select * from public.later_table")), /permission denied/);
    await assert.rejects(as(db, owner, (tx) => tx.query("select public.later_function()")), /permission denied/);
    await db.exec("drop table public.later_table; drop function public.later_function();");
  });
});

describe("today in Palestine (D-12)", () => {
  test("today_hebron() follows Asia/Hebron, not the server", async () => {
    const r = await db.query(
      "select public.today_hebron() = (now() at time zone 'Asia/Hebron')::date as ok",
    );
    assert.equal(r.rows[0].ok, true);
  });
});

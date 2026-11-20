// 3.1: sign-in lookup and attempts (D-26; the 5-tries lock was removed 18/11/2026).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, office, owner;

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  await db.query("update public.staff set email = 'Layla@Example.test' where id = $1", [office.staffId]);
});

const lookup = (login) => asService(db, (tx) => tx.query("select * from public.sign_in_lookup($1)", [login]).then((r) => r.rows[0]));
const record = (login, staffId, success, reason) =>
  asService(db, (tx) =>
    one(tx, "select public.record_sign_in($1, $2, $3, $4, '203.0.113.7', 'test-agent')", [login, staffId, success, reason]),
  );

describe("finding the person", () => {
  test("by username, any case and spaces", async () => {
    const row = await lookup(`  ${office.username.toUpperCase()} `);
    assert.equal(row.staff_id, office.staffId);
    assert.equal(row.can_sign_in, true);
    assert.equal(row.auth_email, `${office.username}@example.test`);
  });

  test("by their own email", async () => {
    assert.equal((await lookup("layla@example.test")).staff_id, office.staffId);
  });

  test("an unknown login finds nobody", async () => {
    assert.equal(await lookup("nobody"), undefined);
  });

  test("a deactivated or archived account can't sign in", async () => {
    const gone = await addStaff(db, { role: "office", active: false });
    assert.equal((await lookup(gone.username)).can_sign_in, false);
  });

  test("an account that was never activated can't sign in", async () => {
    await db.query("insert into public.staff (username, name, role) values ('not.yet', 'لسا ما فعّل', 'office')");
    assert.equal((await lookup("not.yet")).can_sign_in, false);
  });

  test("two staff can't share an email", async () => {
    await assert.rejects(
      db.query("update public.staff set email = 'layla@example.TEST' where id = $1", [owner.staffId]),
      /duplicate key/,
    );
  });
});

describe("no lock after wrong tries (removed 18/11/2026, D-26)", () => {
  test("many wrong tries never lock, and each one is still recorded", async () => {
    const who = await addStaff(db, { role: "office" });
    for (let i = 0; i < 8; i++) assert.equal(await record(who.username, who.staffId, false, "wrong_password"), null);
    assert.equal((await lookup(who.username)).locked_until, null);
    const n = await one(db, "select count(*)::int from public.login_events where staff_id = $1 and not success", [who.staffId]);
    assert.equal(n, 8);
  });

  test("unknown logins don't lock either", async () => {
    for (let i = 0; i < 6; i++) assert.equal(await record("ghost", null, false, "unknown_login"), null);
  });
});

describe("the records themselves", () => {
  test("attempts can't be changed or deleted", async () => {
    await record(office.username, office.staffId, true, "ok");
    await assert.rejects(db.query("delete from public.login_events"), /not allowed/);
    await assert.rejects(asService(db, (tx) => tx.query("update public.login_events set success = true")), /permission denied/);
  });

  test("staff with audit or staff permission read them; others see nothing", async () => {
    assert.ok((await as(db, owner, (tx) => one(tx, "select count(*)::int from public.login_events"))) > 0);
    assert.equal(await as(db, office, (tx) => one(tx, "select count(*)::int from public.login_events")), 0);
  });

  test("staff can't call the server-only functions", async () => {
    await assert.rejects(as(db, owner, (tx) => tx.query("select * from public.sign_in_lookup('x')")), /permission denied/);
    await assert.rejects(
      as(db, owner, (tx) => tx.query("select public.record_sign_in('x', null, true, 'ok')")),
      /permission denied/,
    );
  });
});

describe("my_sign_in_state", () => {
  test("tells a manager without the code yet who they are, but my_permissions stays empty", async () => {
    const boss = { ...(await addStaff(db, { role: "owner" })), aal: "aal1" };
    const state = await as(db, boss, (tx) => tx.query("select * from public.my_sign_in_state()").then((r) => r.rows[0]));
    assert.equal(state.staff_id, boss.staffId);
    assert.equal(state.mfa_required, true);
    assert.equal(state.can_sign_in, true);
    assert.deepEqual(await as(db, boss, (tx) => one(tx, "select public.my_permissions()")), []);
  });

  test("a login with no staff row gets nothing", async () => {
    const { rows } = await db.query("insert into auth.users (email) values ('stray@example.test') returning id");
    const state = await as(db, { userId: rows[0].id }, (tx) => tx.query("select * from public.my_sign_in_state()"));
    assert.equal(state.rows.length, 0);
  });
});

// 3.1: sign-in lookup, attempts, and the 5-tries lock (D-26).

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

describe("5 wrong tries lock it for 15 minutes", () => {
  test("4 wrong tries: not locked; the 5th locks", async () => {
    const who = await addStaff(db, { role: "office" });
    for (let i = 0; i < 4; i++) assert.equal(await record(who.username, who.staffId, false, "wrong_password"), null);
    const until = await record(who.username, who.staffId, false, "wrong_password");
    assert.ok(until instanceof Date);
    const minutes = (until.getTime() - Date.now()) / 60000;
    assert.ok(minutes > 14 && minutes <= 15, `locked for ${minutes} minutes`);
    assert.ok((await lookup(who.username)).locked_until);
  });

  test("the lock leaves a 'locked' line in the audit log for the manager", async () => {
    const who = await addStaff(db, { role: "office" });
    for (let i = 0; i < 5; i++) await record(who.username, who.staffId, false, "wrong_password");
    const n = await one(db, "select count(*)::int from public.audit_log where record_id = $1 and reason = 'locked'", [who.staffId]);
    assert.equal(n, 1);
  });

  test("a success clears the count", async () => {
    const who = await addStaff(db, { role: "office" });
    for (let i = 0; i < 4; i++) await record(who.username, who.staffId, false, "wrong_password");
    await record(who.username, who.staffId, true, "ok");
    assert.equal(await record(who.username, who.staffId, false, "wrong_password"), null);
  });

  test("wrong two-step codes count too", async () => {
    const who = await addStaff(db, { role: "owner" });
    await record(who.username, who.staffId, true, "ok");
    for (let i = 0; i < 4; i++) await record(who.username, who.staffId, false, "mfa_wrong");
    assert.ok(await record(who.username, who.staffId, false, "mfa_wrong"));
  });

  test("tries while locked don't extend the lock", async () => {
    const who = await addStaff(db, { role: "office" });
    let until;
    for (let i = 0; i < 5; i++) until = await record(who.username, who.staffId, false, "wrong_password");
    const again = await record(who.username, who.staffId, false, "locked");
    assert.equal(again.getTime(), until.getTime());
  });

  test("old wrong tries (over 15 minutes) don't count", async () => {
    const who = await addStaff(db, { role: "office" });
    for (let i = 0; i < 4; i++) await record(who.username, who.staffId, false, "wrong_password");
    // Move them back 20 minutes, past the database owner (the table refuses any app change).
    await db.exec("alter table public.login_events disable trigger login_events_append_only");
    await db.query("update public.login_events set at = at - interval '20 minutes' where staff_id = $1", [who.staffId]);
    await db.exec("alter table public.login_events enable trigger login_events_append_only");
    assert.equal(await record(who.username, who.staffId, false, "wrong_password"), null);
  });

  test("username and email share one count (no extra tries by switching)", async () => {
    const who = await addStaff(db, { role: "office" });
    await db.query("update public.staff set email = $2 where id = $1", [who.staffId, `${who.username}@mail.test`]);
    for (let i = 0; i < 2; i++) await record(who.username, who.staffId, false, "wrong_password");
    for (let i = 0; i < 2; i++) await record(`${who.username}@mail.test`, who.staffId, false, "wrong_password");
    assert.ok(await record(who.username.toUpperCase(), who.staffId, false, "wrong_password"));
    assert.ok((await lookup(`${who.username}@mail.test`)).locked_until);
  });

  test("unknown logins are counted too (no guessing usernames freely)", async () => {
    for (let i = 0; i < 4; i++) await record("ghost", null, false, "unknown_login");
    assert.ok(await record("ghost", null, false, "unknown_login"));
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

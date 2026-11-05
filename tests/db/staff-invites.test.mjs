// 3.5: staff and permissions (D-25). Invite links work once, for 48 hours, only the newest one;
// switching an account off stops it at once and needs a reason; the list for the staff permission.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, manager2, newcomer, boss;

const invite = (who, staffId) => as(db, who, (tx) => one(tx, "select public.create_staff_invite($1)", [staffId]));
const lookup = (token) => asService(db, async (tx) => (await tx.query("select * from public.invite_lookup($1)", [token])).rows);
const use = (token, userId) => asService(db, (tx) => one(tx, "select public.use_staff_invite($1, $2)", [token, userId]));
const newUser = async (email) => (await db.query("insert into auth.users (email) values ($1) returning id", [email])).rows[0].id;
const setActive = (who, staffId, active, reason = "ترك الشغل") =>
  as(db, who, (tx) => one(tx, "select public.set_staff_active($1, $2, $3)", [staffId, active, reason]));

async function addPending(who, name, role = "office") {
  return as(db, who, (tx) =>
    one(tx, "insert into public.staff (username, name, role) values ($1, $2, $3) returning id", [
      `u${Math.random().toString(36).slice(2, 10)}`,
      name,
      role,
    ]),
  );
}

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner", mfa: false });
  office = await addStaff(db, { role: "office" });
  boss = await addStaff(db, { role: "office", extra: ["staff"] });
  newcomer = await addPending(owner, "موظفة جديدة");
  manager2 = await addPending(owner, "مدير ثاني", "owner");
});

describe("create_staff_invite", () => {
  test("the staff permission makes a link; the database keeps only its hash", async () => {
    const token = await invite(owner, newcomer);
    assert.match(token, /^[0-9a-f]{48}$/);
    const stored = await one(db, "select token_hash from public.staff_invites where staff_id = $1", [newcomer]);
    assert.notEqual(stored, token);
    assert.equal(stored.length, 64);
    const [row] = await lookup(token);
    assert.equal(row.staff_id, newcomer);
    assert.equal(row.name, "موظفة جديدة");
  });

  test("the token never shows in the audit log", async () => {
    const { rows } = await db.query("select new_data from public.audit_log where table_name = 'staff_invites'");
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => r.new_data.token_hash === "[hidden]"));
  });

  test("without the staff permission, or a manager's row without being one: no", async () => {
    await assert.rejects(invite(office, newcomer), /forbidden/);
    await assert.rejects(invite(boss, manager2), /forbidden/);
    assert.match(await invite(boss, newcomer), /^[0-9a-f]{48}$/);
  });

  test("a newer link ends the older one", async () => {
    const first = await invite(owner, newcomer);
    const second = await invite(owner, newcomer);
    assert.equal((await lookup(first)).length, 0);
    assert.equal((await lookup(second)).length, 1);
  });

  test("staff can't read invites directly", async () => {
    await assert.rejects(as(db, owner, (tx) => tx.query("select * from public.staff_invites")), /permission denied/);
  });
});

describe("use_staff_invite", () => {
  test("ties the login to the staff row, once", async () => {
    const token = await invite(owner, newcomer);
    const user = await newUser("newcomer@example.test");
    assert.equal(await use(token, user), true);
    assert.equal(await one(db, "select user_id from public.staff where id = $1", [newcomer]), user);
    assert.ok(await one(db, "select activated_at from public.staff where id = $1", [newcomer]));
    assert.equal(await use(token, await newUser("again@example.test")), false);
    assert.equal((await lookup(token)).length, 0);
  });

  test("an activated account gets no new link", async () => {
    await assert.rejects(invite(owner, newcomer), /invalid_input/);
  });

  test("an expired link doesn't work", async () => {
    const later = await addPending(owner, "متأخرة");
    const token = await invite(owner, later);
    await db.query("alter table public.staff_invites disable trigger user");
    await db.query("update public.staff_invites set expires_at = now() - interval '1 minute' where staff_id = $1", [later]);
    await db.query("alter table public.staff_invites enable trigger user");
    assert.equal((await lookup(token)).length, 0);
    assert.equal(await use(token, await newUser("late@example.test")), false);
  });

  test("only the server can look up or use a link", async () => {
    await assert.rejects(as(db, owner, (tx) => tx.query("select * from public.invite_lookup('x')")), /permission denied/);
    await assert.rejects(as(db, owner, (tx) => tx.query("select public.use_staff_invite('x', $1)", [owner.userId])), /permission denied/);
  });
});

describe("set_staff_active", () => {
  test("off needs a reason, stops the account at once, and lands in the audit log with it", async () => {
    await assert.rejects(setActive(owner, office.staffId, false, ""), /invalid_input/);
    assert.equal(await setActive(owner, office.staffId, false, "ترك الشغل"), true);
    assert.equal(await as(db, office, (tx) => one(tx, "select public.current_staff_id()")), null);
    const reason = await one(
      db,
      "select reason from public.audit_log where table_name = 'staff' and record_id = $1 order by id desc limit 1",
      [office.staffId],
    );
    assert.equal(reason, "ترك الشغل");
    assert.equal(await setActive(owner, office.staffId, true, "رجع"), true);
    assert.equal(await as(db, office, (tx) => one(tx, "select public.current_staff_id()")), office.staffId);
  });

  test("switching off ends a link not used yet", async () => {
    const pending = await addPending(owner, "لسا ما فعّلت");
    const token = await invite(owner, pending);
    await setActive(owner, pending, false);
    assert.equal((await lookup(token)).length, 0);
    await assert.rejects(invite(owner, pending), /account_disabled/);
  });

  test("not yourself, not a manager unless you are one, and never the last manager", async () => {
    await assert.rejects(setActive(owner, owner.staffId, false), /invalid_input/);
    await assert.rejects(setActive(boss, owner.staffId, false), /forbidden/);
    await assert.rejects(setActive(office, boss.staffId, false), /forbidden/);
  });
});

describe("staff_list", () => {
  test("everyone for the staff permission, managers first, with the effective permissions and a waiting link", async () => {
    const pending = await addPending(owner, "بتستنى الرابط");
    await invite(owner, pending);
    const { rows } = await as(db, owner, (tx) => tx.query("select * from public.staff_list()"));
    assert.equal(rows[0].role, "owner");
    const me = rows.find((r) => r.id === boss.staffId);
    assert.ok(me.permissions.includes("staff") && me.permissions.includes("finance"));
    assert.equal(me.activated, true);
    const waiting = rows.find((r) => r.id === pending);
    assert.equal(waiting.activated, false);
    assert.ok(waiting.invite_expires_at);
    await assert.rejects(as(db, office, (tx) => tx.query("select * from public.staff_list()")), /forbidden/);
  });

  test("the last successful sign-in", async () => {
    await db.query("insert into public.login_events (login, staff_id, success, reason) values ('x', $1, true, 'ok')", [boss.staffId]);
    const { rows } = await as(db, owner, (tx) => tx.query("select id, last_login_at from public.staff_list()"));
    assert.ok(rows.find((r) => r.id === boss.staffId).last_login_at);
  });
});

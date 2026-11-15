// A new password from the manager's link (D-25): create_password_reset(), reset_lookup(),
// use_password_reset(). Only for an activated, switched-on account; once, for 24 hours; a new link
// stops the old; the activation flow can't use a reset link; and it lands in audit_log.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, boss, other;

const reset = (who, staffId) => as(db, who, (tx) => one(tx, "select public.create_password_reset($1)", [staffId]));
const lookup = (token) => asService(db, async (tx) => (await tx.query("select * from public.reset_lookup($1)", [token])).rows);
const use = (token) => asService(db, (tx) => one(tx, "select public.use_password_reset($1)", [token]));

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner", mfa: false });
  office = await addStaff(db, { role: "office" });
  boss = await addStaff(db, { role: "office", extra: ["staff"] });
  other = await addStaff(db, { role: "office" });
});

describe("the manager's new-password link", () => {
  test("a link for an activated account; only its hash is kept; it finds the person", async () => {
    const token = await reset(owner, office.staffId);
    assert.match(token, /^[0-9a-f]{48}$/);
    const [row] = await lookup(token);
    assert.equal(row.staff_id, office.staffId);
    assert.equal(await one(db, "select kind from public.staff_invites where staff_id = $1 and used_at is null and revoked_at is null", [office.staffId]), "reset");
  });

  test("used once: returns their login, then stops; it's in the audit log", async () => {
    const token = await reset(owner, office.staffId);
    assert.equal(await use(token), office.userId);
    assert.equal(await use(token), null);
    assert.deepEqual(await lookup(token), []);
    const logged = await one(db, "select count(*) from public.audit_log where table_name = 'staff' and record_id = $1 and new_data ->> 'password' = 'reset_link'", [office.staffId]);
    assert.equal(Number(logged), 1);
  });

  test("a newer link stops the older one", async () => {
    const first = await reset(owner, other.staffId);
    const second = await reset(owner, other.staffId);
    assert.deepEqual(await lookup(first), []);
    assert.equal((await lookup(second)).length, 1);
  });

  test("not for a switched-off account, and switching off ends a waiting link", async () => {
    const token = await reset(owner, other.staffId);
    await as(db, owner, (tx) => tx.query("select public.set_staff_active($1, false, 'ترك الشغل')", [other.staffId]));
    assert.deepEqual(await lookup(token), []);
    assert.equal(await use(token), null);
    await assert.rejects(reset(owner, other.staffId), /account_disabled/);
  });

  test("the activation flow can't use a reset link, and a reset can't use an activation link", async () => {
    const token = await reset(owner, boss.staffId);
    assert.deepEqual((await asService(db, (tx) => tx.query("select * from public.invite_lookup($1)", [token]))).rows, []);
    const pending = await as(db, owner, (tx) => one(tx, "insert into public.staff (username, name, role) values ('newbie', 'جديدة', 'office') returning id"));
    const activation = await as(db, owner, (tx) => one(tx, "select public.create_staff_invite($1)", [pending]));
    assert.deepEqual(await lookup(activation), []);
    assert.equal(await use(activation), null);
    await assert.rejects(reset(owner, pending), /invalid_input/);
  });

  test("only who may manage this staff member; staff can't read or use links directly", async () => {
    await assert.rejects(reset(office, boss.staffId), /forbidden/);
    await assert.rejects(reset(boss, owner.staffId), /forbidden/);
    assert.match(await reset(boss, office.staffId), /^[0-9a-f]{48}$/);
    await assert.rejects(as(db, office, (tx) => tx.query("select * from public.reset_lookup('x')")), /permission denied/);
    await assert.rejects(as(db, office, (tx) => tx.query("select public.use_password_reset('x')")), /permission denied/);
  });
});

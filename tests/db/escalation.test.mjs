// 6.5: escalation — after unanswered messages to whoever is responsible (6.1), and late cases to
// the manager; «تحويل للمدير» in the call result goes to the manager too.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, ids;

const task = (id) => one(db, "select row_to_json(f) from public.follow_up_tasks f where id = $1", [id]);
const late = (day) => one(db, "select public.escalate_late_followups($1::date)", [day]);
const shift = (d, n) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const EXPIRES = "2026-12-20";

let n = 0;
async function newTask(expires = EXPIRES) {
  const policy = await as(db, office, async (tx) => {
    const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ('عميل', true) returning id");
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [c, `+97059${String(8000000 + ++n)}`]);
    return one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium, responsible_staff_id)
       values ($1, $2, $3, $4, $5::date - 365, $5::date, 0, $6) returning id`,
      [`HL-${++n}`, c, ids.health, ids.company, expires, office.staffId],
    );
  });
  await one(db, "select public.generate_reminders($1::date)", [shift(expires, -7)]);
  return one(db, "select id from public.follow_up_tasks where subject_id = $1", [policy]);
}

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
  });
});

describe("late → the manager", () => {
  test("expired 3 days with no contact: to the manager, once", async () => {
    const t = await newTask();
    assert.equal(await late(shift(EXPIRES, 2)), 0);
    assert.equal((await task(t)).assigned_to, office.staffId);
    assert.ok((await late(shift(EXPIRES, 3))) >= 1);
    const after = await task(t);
    assert.equal(after.assigned_to, owner.staffId);
    assert.equal(after.status, "escalated");
    assert.ok(after.manager_escalated_at);
    assert.ok(after.escalated_at, "the trigger stamps when it became escalated");
    // Once only: put it back and it isn't taken again.
    await db.query("update public.follow_up_tasks set assigned_to = $2 where id = $1", [t, office.staffId]);
    await late(shift(EXPIRES, 4));
    assert.equal((await task(t)).assigned_to, office.staffId);
  });

  test("a recent contact keeps it with whoever is on it", async () => {
    const t = await newTask();
    const customer = await one(db, "select customer_id from public.follow_up_tasks where id = $1", [t]);
    await db.query(
      "insert into public.contact_logs (follow_up_id, customer_id, kind, outcome, at) values ($1, $2, 'whatsapp_call', 'no_answer', $3::date + time '10:00')",
      [t, customer, shift(EXPIRES, 2)],
    );
    await late(shift(EXPIRES, 3));
    assert.equal((await task(t)).assigned_to, office.staffId);
  });

  test("a customer who answered isn't escalated", async () => {
    const t = await newTask();
    await db.query("update public.follow_up_tasks set customer_replied_at = now() where id = $1", [t]);
    await late(shift(EXPIRES, 5));
    assert.equal((await task(t)).manager_escalated_at, null);
  });

  test("the number of days comes from the settings", async () => {
    await db.query("update public.office_settings set manager_after_days = 7");
    const t = await newTask("2027-01-20");
    await late("2027-01-25");
    assert.equal((await task(t)).manager_escalated_at, null);
    await late("2027-01-27");
    assert.ok((await task(t)).manager_escalated_at);
    await db.query("update public.office_settings set manager_after_days = 3");
  });
});

describe("«تحويل للمدير»", () => {
  test("in the call result: the manager gets it, and it shows on the list as «للمدير»", async () => {
    const t = await newTask(await one(db, "select (public.today_hebron() + 3)::text"));
    await one(db, "select public.generate_reminders(public.today_hebron())");
    const res = await as(db, office, (tx) =>
      one(tx, "select public.save_contact_result($1::jsonb)", [JSON.stringify({ follow_up_id: t, outcome: "no_answer", next_step: "escalate" })]),
    );
    assert.equal(res.ok, true, JSON.stringify(res));
    const after = await task(t);
    assert.equal(after.assigned_to, owner.staffId);
    assert.equal(after.status, "escalated");
    const rows = await as(db, owner, (tx) => tx.query("select id, manager_escalated from public.followup_queue('all', true, 1, 50)").then((r) => r.rows));
    assert.ok(rows.some((r) => r.id === t && r.manager_escalated));
  });
});

describe("rights", () => {
  test("staff can't run the late check", async () => {
    await assert.rejects(as(db, office, (tx) => tx.query("select public.escalate_late_followups()")), /permission denied/);
  });
});

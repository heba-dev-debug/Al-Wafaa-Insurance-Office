// 6.2: followup_queue() and followup_stats() — today's list by priority, the filters, "mine", and rights.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, other, noFollowup, ids, today;

const shift = (date, days) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const queue = (who, filter = "all", mine = false) =>
  as(db, who, (tx) => tx.query("select * from public.followup_queue($1, $2, 1, 50)", [filter, mine]).then((r) => r.rows));
const stats = (who) => as(db, who, (tx) => tx.query("select * from public.followup_stats()").then((r) => r.rows[0]));

let n = 0;
async function policyFor(name, expiresIn, staff) {
  return as(db, office, async (tx) => {
    const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ($1, true) returning id", [name]);
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [c, `+97059${String(2000000 + ++n)}`]);
    const v = await one(tx, "insert into public.vehicles (customer_id, plate) values ($1, $2) returning id", [c, `7-${4500 + n}-95`]);
    return one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, vehicle_id, starts_on, expires_on, premium, responsible_staff_id)
       values ($1, $2, $3, $4, $5, $6::date - 365, $6::date, 100, $7) returning id`,
      [`TK-${n}`, c, ids.car, ids.company, v, shift(today, expiresIn), staff],
    );
  });
}

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  other = await addStaff(db, { role: "office" });
  noFollowup = await addStaff(db, { role: "office", revoked: ["followup"] });
  today = await one(db, "select public.today_hebron()::text");
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.car = await one(tx, "insert into public.insurance_types (name, subject) values ('سيارة', 'vehicle') returning id");
  });
  ids.expired = await policyFor("عميل منتهي", -2, office.staffId);
  ids.soon = await policyFor("عميل قريب", 1, other.staffId);
  ids.week = await policyFor("عميل بعد أسبوع", 7, office.staffId);
  ids.far = await policyFor("عميل بعيد", 30, office.staffId);
  await one(db, "select public.generate_reminders(public.today_hebron())");
  // The soon one: two messages sent, no answer.
  await db.query("update public.reminders set status = 'sent' where subject_id = $1", [ids.soon]);
  await db.query("update public.follow_up_tasks set unanswered_count = 2 where subject_id = $1", [ids.soon]);
});

describe("the list", () => {
  test("today's tasks, expired first, the far one not yet; with the plate and the phone", async () => {
    const rows = await queue(office);
    assert.deepEqual(
      rows.map((r) => r.subject_id),
      [ids.expired, ids.soon, ids.week],
    );
    assert.equal(rows[0].kind_label, "تأمين سيارة");
    assert.match(rows[0].detail, /^7-\d+-95$/);
    assert.match(rows[0].phone, /^\+97059/);
    assert.equal(rows[0].days_left, -2);
    assert.equal(Number(rows[0].total), 3);
  });

  test("filters: expired, no reply, expiring", async () => {
    assert.deepEqual((await queue(office, "expired")).map((r) => r.subject_id), [ids.expired]);
    assert.deepEqual((await queue(office, "no_reply")).map((r) => r.subject_id), [ids.soon]);
    assert.deepEqual((await queue(office, "expiring")).map((r) => r.subject_id), [ids.soon, ids.week]);
  });

  test("mine: only the tasks assigned to me", async () => {
    assert.deepEqual((await queue(other, "all", true)).map((r) => r.subject_id), [ids.soon]);
  });

  test("the last contact shows, and a closed task leaves the list", async () => {
    const task = await one(db, "select id from public.follow_up_tasks where subject_id = $1", [ids.week]);
    const customer = await one(db, "select customer_id from public.policies where id = $1", [ids.week]);
    await as(db, office, (tx) =>
      tx.query("insert into public.contact_logs (follow_up_id, customer_id, kind, outcome) values ($1, $2, 'whatsapp_call', 'remind_later')", [task, customer]),
    );
    const row = (await queue(office)).find((r) => r.subject_id === ids.week);
    assert.equal(row.last_outcome, "remind_later");
    await as(db, office, (tx) =>
      tx.query("update public.follow_up_tasks set status = 'closed', close_reason = 'declined' where id = $1", [task]),
    );
    assert.equal((await queue(office)).some((r) => r.subject_id === ids.week), false);
  });
});

describe("the numbers and rights", () => {
  test("the cards and chips", async () => {
    const s = await stats(office);
    assert.equal(Number(s.due_today), 2);
    assert.equal(Number(s.due_expired), 1);
    assert.equal(Number(s.no_reply), 1);
    // Documents, not tasks: the week one's task is closed, but the policy still expires in 7 days.
    assert.equal(Number(s.expiring_7_policies), 2);
    assert.equal(Number((await stats(other)).mine), 1);
  });

  test("without followup: an empty list", async () => {
    assert.equal((await queue(noFollowup)).length, 0);
    assert.equal(Number((await stats(noFollowup)).due_today), 0);
  });
});

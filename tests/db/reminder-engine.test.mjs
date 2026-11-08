// 6.1: generate_reminders() — the right steps on the right days (D-21), never twice, only for
// customers who agreed and haven't answered, closed on renewal, escalated after two unanswered.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, ids;

const EXPIRES = "2026-12-20";
const shift = (date, days) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const run = (day) => one(db, "select public.generate_reminders($1::date)", [day]);
const steps = (policy) =>
  db
    .query("select step_key, scheduled_for::text as day from public.reminders where subject_id = $1 order by scheduled_for", [policy])
    .then((r) => r.rows.map((x) => `${x.day} ${x.step_key}`));
const task = (policy) =>
  one(db, "select row_to_json(f) from public.follow_up_tasks f where subject_id = $1 order by created_at desc limit 1", [policy]);

let n = 0;
async function customer({ consent = true, phone = true } = {}) {
  return as(db, office, async (tx) => {
    const id = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ('محمد عودة', $1) returning id", [consent]);
    if (phone) await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [id, `+97059${String(1000000 + ++n)}`]);
    return id;
  });
}
const policy = (customerId, expires = EXPIRES) =>
  as(db, office, (tx) =>
    one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium, responsible_staff_id)
       values ($1, $2, $3, $4, $5::date - 365, $5::date, 100, $6) returning id`,
      [`HL-${++n}`, customerId, ids.health, ids.company, expires, office.staffId],
    ),
  );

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

describe("the steps (D-21)", () => {
  test("-7, -3, -1, the day, then every 3 days for 14: on exactly those days", async () => {
    const p = await policy(await customer());
    for (let d = -10; d <= 20; d++) await run(shift(EXPIRES, d));
    assert.deepEqual(await steps(p), [
      `${shift(EXPIRES, -7)} first`,
      `${shift(EXPIRES, -3)} reminder`,
      `${shift(EXPIRES, -1)} last`,
      `${EXPIRES} today`,
      `${shift(EXPIRES, 3)} after_3`,
      `${shift(EXPIRES, 6)} after_6`,
      `${shift(EXPIRES, 9)} after_9`,
      `${shift(EXPIRES, 12)} after_12`,
    ]);
  });

  test("running twice the same day makes nothing new", async () => {
    const p = await policy(await customer());
    await run(shift(EXPIRES, -7));
    const again = await run(shift(EXPIRES, -7));
    assert.equal((await steps(p)).length, 1);
    assert.equal(again.tasks_opened, 0);
  });

  test("the text: first name, document, date; ready for the staff to send", async () => {
    const p = await policy(await customer());
    await run(shift(EXPIRES, -3));
    const r = await one(db, "select row_to_json(r) from public.reminders r where subject_id = $1", [p]);
    assert.equal(r.status, "ready");
    assert.equal(r.message_text.startsWith("مرحبا محمد،"), true);
    assert.match(r.message_text, /بوليصة صحي رقم HL-\d+ بتنتهي بعد 3 أيام، بتاريخ 20\/12\/2026/);
    assert.doesNotMatch(r.message_text, /100/);
  });

  test("a type's own schedule; a step turned off is skipped", async () => {
    const schedule = await as(db, owner, (tx) =>
      one(
        tx,
        `insert into public.reminder_schedules (name, steps, after_every_days, after_max_days)
         values ('سفر', '[{"offset": -14, "key": "early"}, {"offset": -1, "key": "last", "enabled": false}]', 7, 7) returning id`,
      ),
    );
    const travel = await as(db, owner, (tx) =>
      one(tx, "insert into public.insurance_types (name, subject, reminder_schedule_id) values ('سفر', 'none', $1) returning id", [schedule]),
    );
    const c = await customer();
    const p = await as(db, office, (tx) =>
      one(
        tx,
        `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium)
         values ('TR-1', $1, $2, $3, '2026-01-01', $4, 50) returning id`,
        [c, travel, ids.company, EXPIRES],
      ),
    );
    for (let d = -20; d <= 10; d++) await run(shift(EXPIRES, d));
    assert.deepEqual(await steps(p), [`${shift(EXPIRES, -14)} early`, `${shift(EXPIRES, 7)} after_7`]);
  });
});

describe("who gets messages", () => {
  test("no consent or no phone: no message, but the staff still get the task", async () => {
    const noConsent = await policy(await customer({ consent: false }));
    const noPhone = await policy(await customer({ phone: false }));
    await run(shift(EXPIRES, -7));
    assert.deepEqual(await steps(noConsent), []);
    assert.deepEqual(await steps(noPhone), []);
    assert.equal((await task(noConsent)).status, "open");
    assert.equal((await task(noPhone)).status, "open");
  });

  test("after the customer answers, no more messages", async () => {
    const p = await policy(await customer());
    await run(shift(EXPIRES, -7));
    await db.query("update public.follow_up_tasks set customer_replied_at = now() where subject_id = $1", [p]);
    await run(shift(EXPIRES, -3));
    assert.equal((await steps(p)).length, 1);
  });

  test("nothing before the first step", async () => {
    const p = await policy(await customer());
    await run(shift(EXPIRES, -8));
    assert.deepEqual(await steps(p), []);
    assert.equal(await task(p), undefined);
  });
});

describe("the follow-up task", () => {
  test("opened once, for whoever is responsible, and on today's list every day after expiry", async () => {
    const p = await policy(await customer());
    await run(shift(EXPIRES, -7));
    const first = await task(p);
    assert.equal(first.assigned_to, office.staffId);
    assert.equal(first.due_on, shift(EXPIRES, -7));
    await run(shift(EXPIRES, 1));
    await run(shift(EXPIRES, 2));
    const later = await task(p);
    assert.equal(later.id, first.id);
    assert.equal(later.due_on, shift(EXPIRES, 2));
  });

  test("priority: expired above close, close above far", async () => {
    const expired = await policy(await customer(), shift(EXPIRES, -2));
    const today = await policy(await customer(), EXPIRES);
    const week = await policy(await customer(), shift(EXPIRES, 6));
    await run(EXPIRES);
    const [a, b, c] = await Promise.all([task(expired), task(today), task(week)]);
    assert.ok(a.priority > b.priority && b.priority > c.priority, `${a.priority} ${b.priority} ${c.priority}`);
  });

  test("two messages sent without an answer: escalated", async () => {
    const p = await policy(await customer());
    await run(shift(EXPIRES, -7));
    await run(shift(EXPIRES, -3));
    await db.query("update public.reminders set status = 'sent' where subject_id = $1", [p]);
    const res = await run(shift(EXPIRES, -2));
    const t = await task(p);
    assert.equal(t.unanswered_count, 2);
    assert.equal(t.status, "escalated");
    assert.ok(res.escalated >= 1);
  });

  test("a snooze ends on its date", async () => {
    const p = await policy(await customer());
    await run(shift(EXPIRES, -7));
    await db.query("update public.follow_up_tasks set status = 'snoozed', due_on = $2 where subject_id = $1", [p, shift(EXPIRES, -4)]);
    await run(shift(EXPIRES, -5));
    assert.equal((await task(p)).status, "snoozed");
    await run(shift(EXPIRES, -4));
    assert.equal((await task(p)).status, "open");
  });
});

describe("stopping (D-19)", () => {
  test("renewing closes the old one's task and unsent reminders at once, and no new ones come", async () => {
    const c = await customer();
    const old = await policy(c);
    await run(shift(EXPIRES, -7));
    const res = await as(db, office, (tx) =>
      one(tx, "select public.renew_policy($1, $2::jsonb)", [
        old,
        JSON.stringify({ type_id: ids.health, company_id: ids.company, number: `HL-NEW-${++n}`, starts_on: EXPIRES, expires_on: "2027-12-20", premium: "100" }),
      ]),
    );
    assert.equal(res.ok, true, JSON.stringify(res));
    const t = await task(old);
    assert.equal(t.status, "closed");
    assert.equal(t.close_reason, "renewed");
    assert.equal(await one(db, "select status from public.reminders where subject_id = $1", [old]), "renewed");
    await run(shift(EXPIRES, -3));
    assert.equal((await steps(old)).length, 1);
  });

  test("cancelling closes with a note", async () => {
    const p = await policy(await customer());
    await run(shift(EXPIRES, -7));
    await as(db, office, (tx) => one(tx, "select public.cancel_policy($1, 'العميل باع')", [p]));
    const t = await task(p);
    assert.equal(t.close_reason, "other");
    assert.equal(t.close_note, "الوثيقة انلغت");
  });

  test("licenses too: a vehicle license gets the default schedule", async () => {
    const c = await customer();
    const vehicle = await as(db, office, (tx) => one(tx, "insert into public.vehicles (customer_id, plate) values ($1, '7-4521-95') returning id", [c]));
    const lic = await as(db, office, (tx) =>
      one(tx, "select public.save_license($1::jsonb)", [JSON.stringify({ kind: "vehicle", customer_id: c, vehicle_id: vehicle, expires_on: EXPIRES })]),
    );
    await run(shift(EXPIRES, -1));
    const r = await one(db, "select row_to_json(r) from public.reminders r where subject_id = $1", [lic.id]);
    assert.equal(r.step_key, "last");
    assert.match(r.message_text, /رخصة المركبة 7-4521-95 بتنتهي بكرة، بتاريخ 20\/12\/2026/);
  });
});

describe("rights", () => {
  test("staff can't run the engine; the run is recorded", async () => {
    await assert.rejects(as(db, office, (tx) => tx.query("select public.generate_reminders()")), /permission denied/);
    assert.ok(await one(db, "select count(*)::int from public.reminder_runs"));
  });
});

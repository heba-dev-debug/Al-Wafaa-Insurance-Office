// 6.8: the reminder settings — who may change them, and that the engine follows them.

import assert from "node:assert/strict";
import { before, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, ids;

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

test("only settings changes the schedule and the office's send time, escalation and WhatsApp", async () => {
  const n = await as(db, office, (tx) => tx.query("update public.reminder_schedules set after_max_days = 0 where is_default").then((r) => r.affectedRows));
  assert.equal(n, 0);
  const m = await as(db, office, (tx) => tx.query("update public.office_settings set escalate_after_unanswered = 3").then((r) => r.affectedRows));
  assert.equal(m, 0);
  await as(db, owner, (tx) => tx.query("update public.office_settings set escalate_after_unanswered = 3, whatsapp = '+970599000111', reminder_send_time = '08:30'"));
  assert.equal(await one(db, "select escalate_after_unanswered from public.office_settings"), 3);
  await assert.rejects(as(db, owner, (tx) => tx.query("update public.office_settings set whatsapp = '0599000111'")));
});

test("a step turned off, and no messages after expiry: the engine follows", async () => {
  await as(db, owner, (tx) =>
    tx.query(`update public.reminder_schedules
              set steps = '[{"offset": -7, "key": "first", "enabled": true}, {"offset": -3, "key": "reminder", "enabled": false},
                           {"offset": -1, "key": "last", "enabled": true}, {"offset": 0, "key": "today", "enabled": true}]',
                  after_max_days = 0
              where is_default`),
  );
  const policy = await as(db, office, async (tx) => {
    const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ('عميل', true) returning id");
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, '+970599123123', true)", [c]);
    return one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium)
       values ('HL-1', $1, $2, $3, '2026-01-01', '2026-12-20', 0) returning id`,
      [c, ids.health, ids.company],
    );
  });
  for (const day of ["2026-12-13", "2026-12-17", "2026-12-19", "2026-12-20", "2026-12-23", "2026-12-26"]) {
    await one(db, "select public.generate_reminders($1::date)", [day]);
  }
  const steps = await db
    .query("select step_key from public.reminders where subject_id = $1 order by scheduled_for", [policy])
    .then((r) => r.rows.map((x) => x.step_key));
  assert.deepEqual(steps, ["first", "last", "today"]);
  // The staff still have it every day after expiry.
  assert.equal(await one(db, "select due_on::text from public.follow_up_tasks where subject_id = $1", [policy]), "2026-12-26");
});

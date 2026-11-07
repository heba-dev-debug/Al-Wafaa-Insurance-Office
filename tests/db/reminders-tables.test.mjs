// 1.9: the reminders, follow-up and confirmation-link tables, and who may do what.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, noFollowup, ids;

const HASH = "a".repeat(64);

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  noFollowup = await addStaff(db, { role: "office", revoked: ["followup"] });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
  });
  await as(db, office, async (tx) => {
    ids.customer = await one(tx, "insert into public.customers (full_name) values ('محمد عودة') returning id");
    ids.other = await one(tx, "insert into public.customers (full_name) values ('رنا سعيد') returning id");
    ids.policy = await one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium)
       values ('HL-1', $1, $2, $3, '2026-01-01', '2026-12-01', 100) returning id`,
      [ids.customer, ids.health, ids.company],
    );
  });
  // The engine (6.1) writes reminders and tasks; here the database owner stands in for it.
  ids.reminder = await one(
    db,
    `insert into public.reminders (subject_type, subject_id, customer_id, step_key, scheduled_for)
     values ('policy', $1, $2, 'first', '2026-11-24') returning id`,
    [ids.policy, ids.customer],
  );
  ids.task = await one(
    db,
    `insert into public.follow_up_tasks (subject_type, subject_id, customer_id, due_on)
     values ('policy', $1, $2, '2026-11-24') returning id`,
    [ids.policy, ids.customer],
  );
});

describe("schedules (D-21)", () => {
  test("the office's default: -7, -3, -1, 0, then every 3 days for 14", async () => {
    const s = await one(db, "select row_to_json(s) from public.reminder_schedules s where is_default");
    assert.deepEqual(s.steps.map((x) => x.offset), [-7, -3, -1, 0]);
    assert.equal(s.after_every_days, 3);
    assert.equal(s.after_max_days, 14);
  });

  test("settings edits them; steps are checked; one default only", async () => {
    const id = await as(db, owner, (tx) =>
      one(tx, `insert into public.reminder_schedules (name, steps) values ('رخص', '[{"offset": -14, "key": "early"}]') returning id`),
    );
    assert.ok(id);
    await assert.rejects(
      as(db, owner, (tx) => tx.query(`insert into public.reminder_schedules (name, steps) values ('غلط', '[{"offset": 5, "key": "x1"}]')`)),
      /invalid_input/,
    );
    await assert.rejects(
      as(db, owner, (tx) =>
        tx.query(`insert into public.reminder_schedules (name, steps) values ('مكرر', '[{"offset": -1, "key": "a_b"}, {"offset": -2, "key": "a_b"}]')`),
      ),
      /invalid_input/,
    );
    await assert.rejects(as(db, office, (tx) => tx.query(`insert into public.reminder_schedules (name, steps) values ('بدون', '[]')`)));
    await assert.rejects(db.query(`insert into public.reminder_schedules (name, steps, is_default) values ('ثاني', '[]', true)`), /duplicate key/);
  });

  test("insurance and license types point at a schedule", async () => {
    const schedule = await one(db, "select id from public.reminder_schedules where is_default");
    await as(db, owner, (tx) => tx.query("update public.insurance_types set reminder_schedule_id = $1 where id = $2", [schedule, ids.health]));
    await assert.rejects(
      as(db, owner, (tx) => tx.query("update public.insurance_types set reminder_schedule_id = gen_random_uuid() where id = $1", [ids.health])),
      /foreign key/,
    );
  });
});

describe("reminders and follow-up", () => {
  test("the document has to be the customer's", async () => {
    await assert.rejects(
      db.query(
        `insert into public.reminders (subject_type, subject_id, customer_id, step_key, scheduled_for)
         values ('policy', $1, $2, 'first', '2026-11-24')`,
        [ids.policy, ids.other],
      ),
      /invalid_input/,
    );
  });

  test("never two reminders for the same step and day", async () => {
    await assert.rejects(
      db.query(
        `insert into public.reminders (subject_type, subject_id, customer_id, step_key, scheduled_for)
         values ('policy', $1, $2, 'first', '2026-11-24')`,
        [ids.policy, ids.customer],
      ),
      /duplicate key/,
    );
  });

  test("followup reads and works them; without followup nothing; staff don't create reminders", async () => {
    assert.equal(Number(await as(db, followup, (tx) => one(tx, "select count(*) from public.reminders"))), 1);
    assert.equal(Number(await as(db, noFollowup, (tx) => one(tx, "select count(*) from public.follow_up_tasks"))), 0);
    await as(db, followup, (tx) => tx.query("update public.reminders set status = 'sent' where id = $1", [ids.reminder]));
    assert.equal(await one(db, "select status from public.reminders where id = $1", [ids.reminder]), "sent");
    await assert.rejects(
      as(db, office, (tx) =>
        tx.query(
          `insert into public.reminders (subject_type, subject_id, customer_id, step_key, scheduled_for)
           values ('policy', $1, $2, 'other', '2026-11-25')`,
          [ids.policy, ids.customer],
        ),
      ),
      /permission denied/,
    );
  });

  test("one open task per document; closing needs a reason; closed stays closed", async () => {
    await assert.rejects(
      db.query(
        `insert into public.follow_up_tasks (subject_type, subject_id, customer_id, due_on) values ('policy', $1, $2, '2026-11-25')`,
        [ids.policy, ids.customer],
      ),
      /duplicate key/,
    );
    await assert.rejects(
      as(db, followup, (tx) => tx.query("update public.follow_up_tasks set status = 'closed' where id = $1", [ids.task])),
      /follow_up_tasks_closed_has_reason/,
    );
    await as(db, followup, (tx) =>
      tx.query("update public.follow_up_tasks set status = 'closed', close_reason = 'renewed' where id = $1", [ids.task]),
    );
    await assert.rejects(
      as(db, followup, (tx) => tx.query("update public.follow_up_tasks set status = 'open', close_reason = null where id = $1", [ids.task])),
      /invalid_input/,
    );
  });

  test("a contact log is by the person signed in, and never changed or deleted", async () => {
    const id = await as(db, followup, (tx) =>
      one(tx, "insert into public.contact_logs (follow_up_id, customer_id, kind, outcome) values ($1, $2, 'whatsapp_call', 'no_answer') returning id", [
        ids.task,
        ids.customer,
      ]),
    );
    assert.equal(await one(db, "select staff_id from public.contact_logs where id = $1", [id]), followup.staffId);
    await assert.rejects(as(db, followup, (tx) => tx.query("update public.contact_logs set note = 'x' where id = $1", [id])), /permission denied/);
    await assert.rejects(db.query("delete from public.contact_logs where id = $1", [id]));
  });

  test("a manual message attempt: staff stamped, phone checked; staff can't claim an API send", async () => {
    const id = await as(db, followup, (tx) =>
      one(tx, "insert into public.message_attempts (reminder_id, customer_id, phone, kind) values ($1, $2, '+970599123456', 'message') returning id", [
        ids.reminder,
        ids.customer,
      ]),
    );
    assert.equal(await one(db, "select staff_id from public.message_attempts where id = $1", [id]), followup.staffId);
    await assert.rejects(
      as(db, followup, (tx) =>
        tx.query("insert into public.message_attempts (customer_id, phone, kind) values ($1, '0599123456', 'call')", [ids.customer]),
      ),
    );
    await assert.rejects(
      as(db, followup, (tx) =>
        tx.query("insert into public.message_attempts (customer_id, phone, kind, mode) values ($1, '+970599123456', 'call', 'api')", [ids.customer]),
      ),
      /permission denied/,
    );
  });
});

describe("confirmation links (D-23)", () => {
  test("staff see the answer, never the hash, and can't make links", async () => {
    await asService(db, (tx) =>
      tx.query(
        `insert into public.confirmation_links (subject_type, subject_id, customer_id, token_hash, expires_at)
         values ('policy', $1, $2, $3, now() + interval '30 days')`,
        [ids.policy, ids.customer, HASH],
      ),
    );
    const row = await as(db, followup, (tx) => tx.query("select id, answered from public.confirmation_links").then((r) => r.rows));
    assert.equal(row.length, 1);
    await assert.rejects(as(db, followup, (tx) => tx.query("select token_hash from public.confirmation_links")), /permission denied/);
    await assert.rejects(
      as(db, office, (tx) =>
        tx.query(
          `insert into public.confirmation_links (subject_type, subject_id, customer_id, token_hash, expires_at)
           values ('policy', $1, $2, $3, now())`,
          [ids.policy, ids.customer, "b".repeat(64)],
        ),
      ),
      /permission denied/,
    );
  });

  test("the hash stays out of the audit log", async () => {
    const logged = await one(db, "select new_data ->> 'token_hash' from public.audit_log where table_name = 'confirmation_links' limit 1");
    assert.notEqual(logged, HASH);
  });
});

// 6.3: start_whatsapp() and mark_whatsapp_sent() — the attempt logged, the ready text, a
// confirmation link kept only as a hash, consent respected, and «انبعتت» counting.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, noFollowup, ids;

const start = (who, task, kind) => as(db, who, (tx) => one(tx, "select public.start_whatsapp($1, $2)", [task, kind]));
const sent = (who, attempt) => as(db, who, (tx) => one(tx, "select public.mark_whatsapp_sent($1)", [attempt]));

let n = 0;
async function taskFor({ consent = true, phone = true } = {}) {
  const policy = await as(db, office, async (tx) => {
    const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ('رنا سعيد', $1) returning id", [consent]);
    if (phone) await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [c, `+97056${String(7000000 + ++n)}`]);
    return one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium)
       values ($1, $2, $3, $4, public.today_hebron() - 362, public.today_hebron() + 3, 0) returning id`,
      [`HL-${++n}`, c, ids.health, ids.company],
    );
  });
  await one(db, "select public.generate_reminders(public.today_hebron())");
  return one(db, "select id from public.follow_up_tasks where subject_id = $1", [policy]);
}

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  noFollowup = await addStaff(db, { role: "office", revoked: ["followup"] });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
  });
});

describe("a message", () => {
  test("today's reminder text, the phone, and a token whose hash alone is kept", async () => {
    const task = await taskFor();
    const res = await start(office, task, "message");
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.match(res.phone, /^\+97056/);
    assert.match(res.text, /^مرحبا رنا، بوليصة صحي رقم HL-\d+ بتنتهي بعد 3 أيام/);
    assert.match(res.token, /^[A-Za-z0-9_-]{40,}$/);
    const hash = createHash("sha256").update(res.token).digest("hex");
    assert.equal(Number(await one(db, "select count(*) from public.confirmation_links where token_hash = $1", [hash])), 1);
    assert.equal(Number(await one(db, "select count(*) from public.audit_log where new_data::text like '%' || $1 || '%'", [res.token])), 0);
    const attempt = await one(db, "select row_to_json(a) from public.message_attempts a where id = $1", [res.attempt_id]);
    assert.equal(attempt.status, "opened");
    assert.equal(attempt.staff_id, office.staffId);
    assert.ok(attempt.reminder_id);
  });

  test("«انبعتت»: the attempt and the reminder are sent, and count as unanswered next morning", async () => {
    const task = await taskFor();
    const res = await start(office, task, "message");
    assert.equal((await sent(office, res.attempt_id)).ok, true);
    assert.equal(await one(db, "select status from public.message_attempts where id = $1", [res.attempt_id]), "sent");
    const reminder = await one(db, "select reminder_id from public.message_attempts where id = $1", [res.attempt_id]);
    assert.equal(await one(db, "select status from public.reminders where id = $1", [reminder]), "sent");
    await one(db, "select public.generate_reminders(public.today_hebron() + 1)");
    assert.equal(await one(db, "select unanswered_count from public.follow_up_tasks where id = $1", [task]), 1);
  });

  test("no consent: no message, but a call is fine", async () => {
    const task = await taskFor({ consent: false });
    assert.equal((await start(office, task, "message")).code, "forbidden");
    const call = await start(office, task, "call");
    assert.equal(call.ok, true);
    assert.equal(call.token, null);
  });

  test("no phone: a clear refusal", async () => {
    const task = await taskFor({ phone: false });
    assert.equal((await start(office, task, "call")).code, "invalid_phone");
  });
});

describe("a message outside the steps", () => {
  test("no reminder waiting: a 'manual' one for today, counted once «انبعتت»", async () => {
    const task = await taskFor();
    const subject = await one(db, "select subject_id from public.follow_up_tasks where id = $1", [task]);
    // Today's step was already sent, so nothing is waiting.
    await db.query("update public.reminders set status = 'sent' where subject_id = $1", [subject]);
    const res = await start(office, task, "message");
    assert.equal(res.ok, true, JSON.stringify(res));
    const reminder = await one(db, "select row_to_json(r) from public.reminders r where subject_id = $1 and step_key = 'manual'", [subject]);
    assert.equal(reminder.status, "ready");
    assert.equal(reminder.message_text, res.text);
    await sent(office, res.attempt_id);
    assert.equal(await one(db, "select status from public.reminders where id = $1", [reminder.id]), "sent");
    const again = await start(office, task, "message");
    assert.equal(again.ok, true);
    assert.equal(Number(await one(db, "select count(*) from public.reminders where subject_id = $1 and step_key = 'manual'", [subject])), 1);
  });
});

describe("rights", () => {
  test("without followup: refused; staff can't read the hash", async () => {
    const task = await taskFor();
    assert.equal((await start(noFollowup, task, "call")).code, "forbidden");
    await assert.rejects(as(db, office, (tx) => tx.query("select token_hash from public.confirmation_links")), /permission denied/);
  });
});

// 6.4: save_contact_result() — what each outcome does to the follow-up and the messages.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, noFollowup, ids, today;

const save = (who, p) => as(db, who, (tx) => one(tx, "select public.save_contact_result($1::jsonb)", [JSON.stringify(p)]));
const task = (id) => one(db, "select row_to_json(f) from public.follow_up_tasks f where id = $1", [id]);
const shift = (d, n) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

let n = 0;
async function newTask() {
  const policy = await as(db, office, async (tx) => {
    const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ('سهى الأحمد', true) returning id");
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [c, `+97059${String(4000000 + ++n)}`]);
    return one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium)
       values ($1, $2, $3, $4, public.today_hebron() - 364, public.today_hebron() + 1, 0) returning id`,
      [`HL-${++n}`, c, ids.health, ids.company],
    );
  });
  await one(db, "select public.generate_reminders(public.today_hebron())");
  return one(db, "select id from public.follow_up_tasks where subject_id = $1", [policy]);
}
const waiting = (taskId) =>
  one(
    db,
    `select count(*)::int from public.reminders r join public.follow_up_tasks f on f.subject_id = r.subject_id
     where f.id = $1 and r.status in ('scheduled', 'ready')`,
    [taskId],
  );

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  noFollowup = await addStaff(db, { role: "office", revoked: ["followup"] });
  today = await one(db, "select public.today_hebron()::text");
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
  });
});

describe("outcomes", () => {
  test("will renew: waits until the date, messages stop, the log is by the person", async () => {
    const t = await newTask();
    assert.equal(await waiting(t), 1);
    const res = await save(followup, { follow_up_id: t, outcome: "will_renew", next_on: shift(today, 4), note: "بيمرق الخميس" });
    assert.equal(res.ok, true, JSON.stringify(res));
    const after = await task(t);
    assert.equal(after.status, "snoozed");
    assert.equal(after.due_on, shift(today, 4));
    assert.ok(after.customer_replied_at);
    assert.equal(await waiting(t), 0);
    const log = await one(db, "select row_to_json(l) from public.contact_logs l where follow_up_id = $1", [t]);
    assert.equal(log.outcome, "will_renew");
    assert.equal(log.staff_id, followup.staffId);
    assert.equal(log.note, "بيمرق الخميس");
  });

  test("will renew without a date: three days by default", async () => {
    const t = await newTask();
    await save(office, { follow_up_id: t, outcome: "will_renew" });
    assert.equal((await task(t)).due_on, shift(today, 3));
  });

  test("no answer: back tomorrow, messages go on", async () => {
    const t = await newTask();
    await save(office, { follow_up_id: t, outcome: "no_answer" });
    const after = await task(t);
    assert.equal(after.due_on, shift(today, 1));
    assert.equal(after.customer_replied_at, null);
    assert.equal(await waiting(t), 1);
  });

  test("remind later needs a date", async () => {
    const t = await newTask();
    assert.equal((await save(office, { follow_up_id: t, outcome: "remind_later" })).field, "next_on");
    assert.equal((await save(office, { follow_up_id: t, outcome: "remind_later", next_on: shift(today, -1) })).field, "next_on");
  });

  test("declined, renewed elsewhere, wrong number: closed with that reason", async () => {
    for (const outcome of ["declined", "renewed_elsewhere", "wrong_number"]) {
      const t = await newTask();
      await save(office, { follow_up_id: t, outcome });
      const after = await task(t);
      assert.equal(after.status, "closed");
      assert.equal(after.close_reason, outcome);
      assert.equal(await waiting(t), 0);
    }
  });
});

describe("the next step", () => {
  test("escalate to the manager", async () => {
    const t = await newTask();
    await save(office, { follow_up_id: t, outcome: "no_answer", next_step: "escalate" });
    assert.equal((await task(t)).status, "escalated");
  });

  test("close needs a note as the reason", async () => {
    const t = await newTask();
    assert.equal((await save(office, { follow_up_id: t, outcome: "no_answer", next_step: "close" })).field, "note");
    await save(office, { follow_up_id: t, outcome: "no_answer", next_step: "close", note: "سافر برا البلد" });
    const after = await task(t);
    assert.equal(after.close_reason, "other");
    assert.equal(after.close_note, "سافر برا البلد");
  });

  test("a closed task takes no more results", async () => {
    const t = await newTask();
    await save(office, { follow_up_id: t, outcome: "declined" });
    assert.equal((await save(office, { follow_up_id: t, outcome: "no_answer" })).code, "invalid_input");
  });
});

describe("rights", () => {
  test("without followup: refused, nothing written", async () => {
    const t = await newTask();
    assert.equal((await save(noFollowup, { follow_up_id: t, outcome: "declined" })).code, "forbidden");
    assert.equal((await task(t)).status, "open");
  });
});

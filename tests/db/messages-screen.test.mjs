// 6.7: message_list() and message_stats() — the reminders, what became of them, the answers.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, noFollowup, ids, cases;

const list = (who, filter = "all", q = null) =>
  as(db, who, (tx) => tx.query("select * from public.message_list($1, $2, 7, 1, 50)", [filter, q]).then((r) => r.rows));
const stats = (who) => as(db, who, (tx) => tx.query("select * from public.message_stats(7)").then((r) => r.rows[0]));

let n = 0;
async function newCase(name) {
  const policy = await as(db, office, async (tx) => {
    const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ($1, true) returning id", [name]);
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [c, `+97059${String(6000000 + ++n)}`]);
    return one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium)
       values ($1, $2, $3, $4, public.today_hebron() - 362, public.today_hebron() + 3, 0) returning id`,
      [`HL-${++n}`, c, ids.health, ids.company],
    );
  });
  await one(db, "select public.generate_reminders(public.today_hebron())");
  const task = await one(db, "select id from public.follow_up_tasks where subject_id = $1", [policy]);
  return { policy, task };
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
  cases = {};
  cases.ready = await newCase("جاهز للإرسال");
  cases.sent = await newCase("انبعتله");
  cases.renew = await newCase("بده يجدد");
  // Sent: «رسالة» then «انبعتت».
  const s = await as(db, office, (tx) => one(tx, "select public.start_whatsapp($1, 'message')", [cases.sent.task]));
  await as(db, office, (tx) => one(tx, "select public.mark_whatsapp_sent($1)", [s.attempt_id]));
  // Renew: sent, then the customer pressed «بدي أجدد».
  const r = await as(db, office, (tx) => one(tx, "select public.start_whatsapp($1, 'message')", [cases.renew.task]));
  await as(db, office, (tx) => one(tx, "select public.mark_whatsapp_sent($1)", [r.attempt_id]));
  await asService(db, (tx) => one(tx, "select public.confirm_by_token($1, 'renew')", [r.token]));
});

describe("the list", () => {
  test("every reminder, with the document, the step and the answer", async () => {
    const rows = await list(office);
    assert.equal(rows.length, 3);
    const renew = rows.find((x) => x.customer_name === "بده يجدد");
    assert.equal(renew.answer, "renew");
    assert.equal(renew.step_key, "reminder");
    assert.equal(renew.kind_label, "تأمين صحي");
    assert.ok(renew.sent_at);
    assert.equal(rows.find((x) => x.customer_name === "جاهز للإرسال").sent_at, null);
  });

  test("filters: ready, sent, no reply, renew", async () => {
    assert.deepEqual((await list(office, "ready")).map((x) => x.customer_name), ["جاهز للإرسال"]);
    assert.deepEqual((await list(office, "no_reply")).map((x) => x.customer_name), ["انبعتله"]);
    assert.deepEqual((await list(office, "renew")).map((x) => x.customer_name), ["بده يجدد"]);
    assert.equal((await list(office, "sent")).length, 1, "the renew one's reminder is renewal_requested now, the sent one is sent");
  });

  test("search by name", async () => {
    assert.deepEqual((await list(office, "all", "يجدد")).map((x) => x.customer_name), ["بده يجدد"]);
  });
});

describe("the numbers and rights", () => {
  test("a message answered through its link counts as sent, even without «انبعتت»", async () => {
    const c = await newCase("رد بدون انبعتت");
    const r = await as(db, office, (tx) => one(tx, "select public.start_whatsapp($1, 'message')", [c.task]));
    const before = Number((await stats(office)).sent);
    await asService(db, (tx) => one(tx, "select public.confirm_by_token($1, 'received')", [r.token]));
    assert.equal(Number((await stats(office)).sent), before + 1);
  });

  test("sent, ready, answered, renew", async () => {
    const s = await stats(office);
    assert.ok(Number(s.sent) >= 2);
    assert.ok(Number(s.ready) >= 1);
    assert.ok(Number(s.answered) >= 1);
    assert.equal(Number(s.renew), 1);
  });

  test("without followup: nothing", async () => {
    assert.equal((await list(noFollowup)).length, 0);
  });
});

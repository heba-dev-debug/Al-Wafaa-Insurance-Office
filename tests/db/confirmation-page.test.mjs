// 6.6: confirmation_lookup() and confirm_by_token() — the public page reads and answers by token,
// once, through the server only; «بدي أجدد» puts the customer on today's list.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, ids;

const lookup = (token) => asService(db, (tx) => one(tx, "select public.confirmation_lookup($1)", [token]));
const answer = (token, a) => asService(db, (tx) => one(tx, "select public.confirm_by_token($1, $2)", [token, a]));

let n = 0;
/** A customer with a policy expiring in 3 days, today's reminder, and a link from «رسالة». */
async function linkFor({ snooze = false } = {}) {
  const policy = await as(db, office, async (tx) => {
    const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ('ليلى حمدان', true) returning id");
    await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [c, `+97059${String(5000000 + ++n)}`]);
    const v = await one(tx, "insert into public.vehicles (customer_id, plate) values ($1, $2) returning id", [c, `4-${7700 + n}-96`]);
    return one(
      tx,
      `insert into public.policies (number, customer_id, type_id, company_id, vehicle_id, starts_on, expires_on, premium, responsible_staff_id)
       values ($1, $2, $3, $4, $5, public.today_hebron() - 362, public.today_hebron() + 3, 2900, $6) returning id`,
      [`TK-${++n}`, c, ids.car, ids.company, v, office.staffId],
    );
  });
  await one(db, "select public.generate_reminders(public.today_hebron())");
  const task = await one(db, "select id from public.follow_up_tasks where subject_id = $1", [policy]);
  if (snooze) await db.query("update public.follow_up_tasks set status = 'snoozed', due_on = public.today_hebron() + 5 where id = $1", [task]);
  const res = await as(db, office, (tx) => one(tx, "select public.start_whatsapp($1, 'message')", [task]));
  return { token: res.token, task, policy };
}

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.car = await one(tx, "insert into public.insurance_types (name, subject) values ('سيارة', 'vehicle') returning id");
  });
});

describe("the page", () => {
  test("first name, the document and its date; no amount, no identity", async () => {
    const { token } = await linkFor();
    const v = await lookup(token);
    assert.equal(v.state, "ok");
    assert.equal(v.first_name, "ليلى");
    assert.equal(v.document, "تأمين سيارة");
    assert.match(v.detail, /^4-\d+-96$/);
    assert.equal(v.days_left, 3);
    assert.equal(v.answered, null);
    assert.equal(JSON.stringify(v).includes("2900"), false);
  });

  test("a wrong or malformed token: not found", async () => {
    assert.equal((await lookup("x".repeat(43))).state, "not_found");
    assert.equal((await lookup("'; drop table x; --")).state, "not_found");
  });

  test("expired or revoked: expired", async () => {
    const { token, policy } = await linkFor();
    await db.query("update public.confirmation_links set expires_at = now() - interval '1 minute' where subject_id = $1", [policy]);
    assert.equal((await lookup(token)).state, "expired");
    assert.equal((await answer(token, "renew")).code, "expired");
  });

  test("renewing the document revokes its links", async () => {
    const { token, policy } = await linkFor();
    const vehicle = await one(db, "select vehicle_id from public.policies where id = $1", [policy]);
    const renewed = await as(db, office, (tx) =>
      one(tx, "select public.renew_policy($1, $2::jsonb)", [
        policy,
        JSON.stringify({ type_id: ids.car, company_id: ids.company, vehicle_id: vehicle, number: `TK-NEW-${++n}`, starts_on: "2030-01-01", expires_on: "2031-01-01", premium: "0" }),
      ]),
    );
    assert.equal(renewed.ok, true, JSON.stringify(renewed));
    assert.equal((await lookup(token)).state, "expired");
  });
});

describe("answering", () => {
  test("«استلمت»: recorded once, messages stop, the reminder confirmed", async () => {
    const { token, task } = await linkFor();
    const res = await answer(token, "received");
    assert.equal(res.ok, true);
    assert.equal(res.already, false);
    const t = await one(db, "select row_to_json(f) from public.follow_up_tasks f where id = $1", [task]);
    assert.ok(t.customer_replied_at);
    assert.equal(t.renewal_requested_at, null);
    assert.equal((await lookup(token)).answered, "received");
    const again = await answer(token, "renew");
    assert.equal(again.already, true);
    assert.equal(again.answered, "received");
  });

  test("«بدي أجدد»: back on today's list at the top, even from a snooze", async () => {
    const { token, task } = await linkFor({ snooze: true });
    await answer(token, "renew");
    const t = await one(db, "select row_to_json(f) from public.follow_up_tasks f where id = $1", [task]);
    assert.equal(t.status, "open");
    assert.equal(t.due_on, await one(db, "select public.today_hebron()::text"));
    assert.ok(t.renewal_requested_at);
    assert.ok(t.priority >= 400);
    const rows = await as(db, office, (tx) => tx.query("select id, renewal_requested from public.followup_queue('renew', false, 1, 50)").then((r) => r.rows));
    assert.ok(rows.some((r) => r.id === task && r.renewal_requested));
  });

  test("a wrong answer is refused", async () => {
    const { token } = await linkFor();
    assert.equal((await answer(token, "maybe")).code, "invalid_input");
  });
});

describe("rights", () => {
  test("signed-in staff and anonymous visitors can't call them; only the server", async () => {
    const { token } = await linkFor();
    await assert.rejects(as(db, office, (tx) => tx.query("select public.confirmation_lookup($1)", [token])), /permission denied/);
    await assert.rejects(as(db, "anon", (tx) => tx.query("select public.confirm_by_token($1, 'renew')", [token])), /permission denied/);
  });
});

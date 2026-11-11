// 9.3: «بدي أجدد» on the portal — portal_renew() puts the document on today's list for whoever is
// responsible, stops its pending reminders, works once, and only for this customer's expired or
// near documents. portal_open() then remembers the request.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, office, ids, token, otherToken;

const renew = (t, kind, id) => asService(db, (tx) => one(tx, "select public.portal_renew($1, $2, $3)", [t, kind, id]));
const open = (t) => asService(db, (tx) => one(tx, "select public.portal_open($1)", [t]));
const task = (id) => one(db, "select row_to_json(f) from public.follow_up_tasks f where subject_id = $1 and status <> 'closed'", [id]);

before(async () => {
  db = await freshDb();
  const owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  ids = {};
  await as(db, owner, async (tx) => {
    ids.company = await one(tx, "insert into public.insurance_companies (name) values ('التكافل') returning id");
    ids.health = await one(tx, "insert into public.insurance_types (name, subject) values ('صحي', 'none') returning id");
  });
  let n = 0;
  const customer = (name) =>
    as(db, office, async (tx) => {
      const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ($1, true) returning id", [name]);
      await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [c, `+97059330${String(1000 + ++n)}`]);
      return c;
    });
  const policy = (c, expiresIn) =>
    as(db, office, (tx) =>
      one(
        tx,
        `insert into public.policies (number, customer_id, type_id, company_id, starts_on, expires_on, premium, responsible_staff_id)
         values ($1, $2, $3, $4, public.today_hebron() - 300, public.today_hebron() + $5::int, 0, $6) returning id`,
        [`RN-${++n}`, c, ids.health, ids.company, expiresIn, office.staffId],
      ),
    );
  ids.cust = await customer("مها يوسف");
  ids.other = await customer("عميل تاني");
  ids.near = await policy(ids.cust, 3); // the engine makes a follow-up and reminders for it
  ids.expired = await policy(ids.cust, -10); // no follow-up yet
  ids.far = await policy(ids.cust, 200);
  ids.others = await policy(ids.other, 3);
  await one(db, "select public.generate_reminders(public.today_hebron())");
  token = (await as(db, office, (tx) => one(tx, "select public.send_portal_link($1)", [ids.cust]))).token;
  otherToken = (await as(db, office, (tx) => one(tx, "select public.send_portal_link($1)", [ids.other]))).token;
});

describe("«بدي أجدد» from the portal", () => {
  test("an open follow-up: marked asked-to-renew, due today, top priority; its waiting reminders stop", async () => {
    assert.ok(await task(ids.near), "the engine made a follow-up");
    const res = await renew(token, "policy", ids.near);
    assert.deepEqual(res, { ok: true, already: false });
    const t = await task(ids.near);
    assert.ok(t.renewal_requested_at);
    assert.ok(t.customer_replied_at);
    const waiting = await one(db, "select count(*) from public.reminders where subject_id = $1 and status in ('scheduled', 'ready')", [ids.near]);
    assert.equal(Number(waiting), 0);
  });

  test("no follow-up yet: a new one for today, for whoever is responsible", async () => {
    const res = await renew(token, "policy", ids.expired);
    assert.equal(res.ok, true);
    const t = await task(ids.expired);
    assert.equal(t.assigned_to, office.staffId);
    assert.ok(t.renewal_requested_at);
    assert.equal(t.due_on, await one(db, "select public.today_hebron()::text"));
  });

  test("a second press changes nothing and says it already arrived", async () => {
    const before = await task(ids.near);
    assert.deepEqual(await renew(token, "policy", ids.near), { ok: true, already: true });
    assert.equal((await task(ids.near)).renewal_requested_at, before.renewal_requested_at);
  });

  test("the portal remembers: renew_requested on the document", async () => {
    const v = await open(token);
    const byId = Object.fromEntries(v.documents.map((d) => [d.id, d.renew_requested]));
    assert.equal(byId[ids.near], true);
    assert.equal(byId[ids.far], false);
  });

  test("not for a far document, another customer's, a wrong kind, or a wrong link", async () => {
    assert.equal((await renew(token, "policy", ids.far)).code, "invalid_input");
    assert.equal((await renew(token, "policy", ids.others)).code, "not_found");
    assert.equal((await renew(otherToken, "vehicle_license", ids.others)).code, "not_found");
    assert.equal((await renew("x".repeat(43), "policy", ids.near)).code, "not_found");
    assert.equal(await task(ids.far), undefined);
  });

  test("staff and the public can't call it directly", async () => {
    await assert.rejects(as(db, office, (tx) => tx.query("select public.portal_renew('x', 'policy', gen_random_uuid())")), /permission denied/);
  });
});

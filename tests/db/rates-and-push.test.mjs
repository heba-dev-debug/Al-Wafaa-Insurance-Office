// D-48 and D-49 (22/11/2026): the daily exchange rates and the morning notifications.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, followup;

const rates = (who) => as(db, who, async (tx) => (await tx.query("select * from public.current_exchange_rates()")).rows);
const convert = (who, amount, from, to) => as(db, who, (tx) => one(tx, "select public.convert_amount($1, $2, $3)", [amount, from, to]));

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner", mfa: false });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
});

describe("exchange rates", () => {
  test("only the server records the bank's rates, once a day", async () => {
    await assert.rejects(as(db, office, (tx) => tx.query("select public.record_bank_rates(public.today_hebron(), '{}')")));
    const n = await asService(db, (tx) =>
      one(tx, `select public.record_bank_rates(public.today_hebron() - 1, '{"USD": "3.326", "JOD": "4.6915", "EUR": "3.65"}')`),
    );
    assert.equal(n, 2);
    const again = await asService(db, (tx) => one(tx, `select public.record_bank_rates(public.today_hebron() - 1, '{"USD": "3.4"}')`));
    assert.equal(again, 0);
  });

  test("before the office confirms, the latest bank rate is used", async () => {
    const r = await rates(office);
    const usd = r.find((x) => x.currency === "USD");
    assert.equal(usd.source, "bank");
    assert.equal(Number(usd.ils_per_unit), 3.326);
    assert.equal(usd.confirmed_today, false);
  });

  test("the office's rate of the day wins; typing it again replaces it, the old one archived", async () => {
    await as(db, office, (tx) => tx.query("select public.set_office_rate('JOD', 4.7)"));
    await as(db, office, (tx) => tx.query("select public.set_office_rate('JOD', 4.72)"));
    const jod = (await rates(office)).find((x) => x.currency === "JOD");
    assert.equal(jod.source, "office");
    assert.equal(Number(jod.ils_per_unit), 4.72);
    assert.equal(Number(jod.bank_rate), 4.6915);
    assert.equal(jod.confirmed_today, true);
    assert.equal(await one(db, "select count(*)::int from public.exchange_rates where currency = 'JOD' and source = 'office' and archived_at is not null"), 1);
  });

  test("a rate is never edited, and only finance sets one", async () => {
    await assert.rejects(db.query("update public.exchange_rates set ils_per_unit = 5 where currency = 'USD'"), /never changed/);
    await assert.rejects(as(db, followup, (tx) => tx.query("select public.set_office_rate('USD', 3.3)")), (e) => /finance/.test(e.detail));
    await assert.rejects(as(db, office, (tx) => tx.query("select public.set_office_rate('USD', 0)")));
  });

  test("converting: through the shekel, to the agora", async () => {
    assert.deepEqual(await convert(office, "100", "JOD", "ILS"), { amount: "472.00", from: "JOD", to: "ILS", rate: "4.720000" });
    assert.equal((await convert(office, "1000", "ILS", "USD")).amount, "300.66"); // 1000 / 3.326
    assert.equal((await convert(office, "100", "JOD", "USD")).amount, "141.91"); // 100 × 4.72 / 3.326
    await assert.rejects(convert("anon", "1", "ILS", "USD"));
  });
});

describe("notifications", () => {
  const sub = (who, endpoint) =>
    as(db, who, (tx) => one(tx, "select public.push_subscribe($1, $2, $3, 'Android')", [endpoint, "B".repeat(87), "a".repeat(22)]));

  test("staff turn a device on; the same device again stays one row", async () => {
    await sub(followup, "https://push.example.test/1");
    await sub(followup, "https://push.example.test/1");
    await sub(office, "https://push.example.test/2");
    assert.equal(await one(db, "select count(*)::int from public.push_subscriptions where archived_at is null"), 2);
    await assert.rejects(sub("anon", "https://push.example.test/3"));
  });

  test("staff see only their own devices, and never the keys", async () => {
    const mine = await as(db, followup, async (tx) => (await tx.query("select id, device from public.push_subscriptions")).rows);
    assert.equal(mine.length, 1);
    await assert.rejects(as(db, followup, (tx) => tx.query("select p256dh from public.push_subscriptions")));
  });

  test("the morning summary: counts by permission, nothing about a customer", async () => {
    await assert.rejects(as(db, owner, (tx) => tx.query("select * from public.push_digest()")));
    await assert.rejects(as(db, owner, (tx) => tx.query("select public.daily_notifications()")));
    await asService(db, (tx) => tx.query("select public.daily_notifications()"));
    const rows = await asService(db, async (tx) => (await tx.query("select * from public.push_digest()")).rows);
    const byEndpoint = Object.fromEntries(rows.map((r) => [r.endpoint, r]));
    // Followup: no follow-ups yet, so nothing to say. Office has finance, and the USD rate isn't confirmed.
    assert.equal(byEndpoint["https://push.example.test/1"].body, null);
    assert.match(byEndpoint["https://push.example.test/2"].body, /سعر صرف اليوم/);
    assert.equal(byEndpoint["https://push.example.test/2"].url, "/notifications");
  });

  test("the bell keeps the summary, each line with its page; reading it clears the count", async () => {
    const mine = await as(db, office, async (tx) => (await tx.query("select * from public.my_notifications()")).rows);
    assert.equal(mine.length, 1);
    assert.deepEqual(mine[0].lines.at(-1), { text: "سعر صرف اليوم لسا ما تأكّد", url: "/finance" });
    assert.equal(await as(db, office, (tx) => one(tx, "select public.notifications_unread()")), 1);
    // Someone else's isn't seen.
    assert.equal(await as(db, followup, (tx) => one(tx, "select count(*)::int from public.staff_notifications")), 0);
    await as(db, office, (tx) => tx.query("select public.mark_notifications_read()"));
    assert.equal(await as(db, office, (tx) => one(tx, "select public.notifications_unread()")), 0);
  });

  test("running the job again the same day: still one, unread again only if it changed", async () => {
    await asService(db, (tx) => tx.query("select public.daily_notifications()"));
    assert.equal(await as(db, office, (tx) => one(tx, "select public.notifications_unread()")), 0);
    await as(db, office, (tx) => tx.query("select public.set_office_rate('USD', 3.3)"));
    await asService(db, (tx) => tx.query("select public.daily_notifications()"));
    // Both rates confirmed now: office has nothing left to say, the old summary stays as it was.
    assert.equal(await as(db, office, (tx) => one(tx, "select count(*)::int from public.my_notifications()")), 1);
  });

  test("a device that's gone is archived; turning off is one's own", async () => {
    const id = await one(db, "select id from public.push_subscriptions where endpoint = 'https://push.example.test/1' and archived_at is null");
    await asService(db, (tx) => tx.query("select public.push_result($1, false, true, '410 Gone')", [id]));
    assert.ok(await one(db, "select archived_at from public.push_subscriptions where id = $1", [id]));
    assert.equal(await as(db, followup, (tx) => one(tx, "select public.push_unsubscribe('https://push.example.test/2')")), false);
    assert.equal(await as(db, office, (tx) => one(tx, "select public.push_unsubscribe('https://push.example.test/2')")), true);
  });
});

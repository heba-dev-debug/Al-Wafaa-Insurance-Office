// scripts/demo-data.sql on a fresh test database: it runs end to end through the app's own
// functions and fills every screen, and it refuses a database that already has customers.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";

import { addStaff, freshDb, one } from "./harness.mjs";

const script = readFileSync(join(import.meta.dirname, "..", "..", "scripts", "demo-data.sql"), "utf8");
let db;
const count = async (sql) => Number(await one(db, sql));

before(async () => {
  db = await freshDb();
  await addStaff(db, { role: "owner" });
});

describe("demo-data.sql", () => {
  test("fills a small, varied office", async () => {
    await db.exec(script);
    assert.equal(await count("select count(*) from public.customers"), 12);
    assert.ok((await count("select count(*) from public.policies")) >= 11);
    assert.equal(await count("select count(*) from public.policies where status = 'renewed'"), 1);
    assert.equal(await count("select count(*) from public.vehicle_licenses") + (await count("select count(*) from public.personal_licenses")), 4);
    assert.ok((await count("select count(*) from public.payments")) >= 8);
    assert.equal(await count("select count(*) from public.payment_reversals"), 1);
    assert.ok((await count("select count(*) from public.follow_up_tasks where status <> 'closed'")) >= 4);
    assert.ok((await count("select count(*) from public.contact_logs")) >= 1);
    assert.equal(await count("select count(*) from public.portal_links where revoked_at is null"), 1);
    assert.ok((await count("select count(*) from public.paper_refs")) >= 5);
  });

  test("refuses a database that already has customers", async () => {
    await assert.rejects(db.exec(script), /already has customers/);
  });

  test("demo-clear.sql empties it again, and the data goes back in", async () => {
    await db.exec(readFileSync(join(import.meta.dirname, "..", "..", "scripts", "demo-clear.sql"), "utf8"));
    assert.equal(await count("select count(*) from public.customers"), 0);
    assert.equal(await count("select count(*) from public.staff"), 1);
    await db.exec(script);
    assert.equal(await count("select count(*) from public.customers"), 12);
  });
});

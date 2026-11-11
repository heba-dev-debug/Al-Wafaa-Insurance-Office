// 9.1: the customer's own link — send_portal_link(), revoke_portal_link(), portal_open().
// Only the hash is kept, one active link per customer, the manager alone revokes, and every
// open is counted and audited.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, noCustomers;

const send = (who, customer) => as(db, who, (tx) => one(tx, "select public.send_portal_link($1)", [customer]));
const revoke = (who, customer) => as(db, who, (tx) => one(tx, "select public.revoke_portal_link($1)", [customer]));
const open = (token) => asService(db, (tx) => one(tx, "select public.portal_open($1)", [token]));
const hash = (t) => createHash("sha256").update(t).digest("hex");

let n = 0;
async function customer({ consent = true, phone = true } = {}) {
  return as(db, office, async (tx) => {
    const c = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ('سلمى خالد', $1) returning id", [consent]);
    if (phone) await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [c, `+97059${String(7100000 + ++n)}`]);
    return c;
  });
}

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  noCustomers = await addStaff(db, { role: "office", revoked: ["customers"] });
});

describe("sending the link", () => {
  test("the phone, the text and a token whose hash alone is kept, never in the audit log", async () => {
    const c = await customer();
    const res = await send(office, c);
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.match(res.phone, /^\+97059/);
    assert.match(res.text, /^مرحبا سلمى، هاد رابطك الخاص/);
    assert.match(res.token, /^[A-Za-z0-9_-]{40,60}$/);
    assert.equal(Number(await one(db, "select count(*) from public.portal_links where token_hash = $1 and revoked_at is null", [hash(res.token)])), 1);
    assert.equal(Number(await one(db, "select count(*) from public.audit_log where new_data::text like '%' || $1 || '%'", [hash(res.token)])), 0);
  });

  test("sending again stops the old link: one active link per customer", async () => {
    const c = await customer();
    const first = await send(office, c);
    const second = await send(office, c);
    assert.equal((await open(first.token)).state, "not_found");
    assert.equal((await open(second.token)).state, "ok");
    assert.equal(await one(db, "select revoke_reason from public.portal_links where token_hash = $1", [hash(first.token)]), "replaced");
  });

  test("no consent, no WhatsApp number, or no customers permission: no link", async () => {
    assert.equal((await send(office, await customer({ consent: false }))).code, "forbidden");
    assert.equal((await send(office, await customer({ phone: false }))).code, "invalid_phone");
    assert.equal((await send(noCustomers, await customer())).code, "forbidden");
    assert.equal((await send(office, "00000000-0000-0000-0000-000000000000")).code, "not_found");
  });

  test("staff read the link's state but never its hash, and can't write it", async () => {
    const c = await customer();
    await send(office, c);
    const row = await as(db, office, (tx) => one(tx, "select json_build_object('n', open_count, 'r', revoked_at) from public.portal_links where customer_id = $1", [c]));
    assert.equal(row.n, 0);
    await assert.rejects(as(db, office, (tx) => tx.query("select token_hash from public.portal_links")), /permission denied/);
    await assert.rejects(as(db, office, (tx) => tx.query("update public.portal_links set revoked_at = null")), /permission denied/);
    await assert.rejects(as(db, office, (tx) => tx.query("select public.portal_open('x')")), /permission denied/);
  });
});

describe("revoking", () => {
  test("only the manager; the link stops at once", async () => {
    const c = await customer();
    const res = await send(office, c);
    assert.equal((await revoke(office, c)).code, "forbidden");
    assert.equal((await revoke(owner, c)).ok, true);
    assert.equal((await open(res.token)).state, "not_found");
    assert.equal((await revoke(owner, c)).code, "not_found");
  });
});

describe("opening", () => {
  test("every open is counted and audited; the page gets the first name and the office only", async () => {
    const c = await customer();
    const res = await send(office, c);
    const first = await open(res.token);
    assert.equal(first.state, "ok");
    assert.equal(first.customer_id, c);
    assert.equal(first.first_name, "سلمى");
    await open(res.token);
    const link = await one(db, "select row_to_json(l) from public.portal_links l where token_hash = $1", [hash(res.token)]);
    assert.equal(link.open_count, 2);
    assert.ok(link.last_opened_at);
    assert.equal(Number(await one(db, "select count(*) from public.audit_log where table_name = 'portal_links' and record_id = $1 and action = 'update'", [link.id])), 2);
  });

  test("a wrong token, a malformed one, or an archived customer: nothing", async () => {
    assert.equal((await open("x".repeat(43))).state, "not_found");
    assert.equal((await open("short")).state, "not_found");
    assert.equal((await open(null)).state, "not_found");
    const c = await customer();
    const res = await send(office, c);
    await db.query("update public.customers set archived_at = now(), archive_reason = 'test' where id = $1", [c]);
    assert.equal((await open(res.token)).state, "not_found");
  });
});

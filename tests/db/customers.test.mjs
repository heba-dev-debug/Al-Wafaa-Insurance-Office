// 1.3: customers, phones, referral sources, and identity numbers (D-13, D-16, D-28, D-34).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, followup, officeNoSensitive, inactive;

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner" });
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  officeNoSensitive = await addStaff(db, { role: "office", revoked: ["sensitive"] });
  inactive = await addStaff(db, { role: "office", active: false });
});

const newCustomer = (who, name = "محمد عودة", extra = {}) =>
  as(db, who, (tx) =>
    one(
      tx,
      "insert into public.customers (full_name, whatsapp_consent) values ($1, $2) returning id",
      [name, extra.consent ?? false],
    ),
  );
const customer = (id) => db.query("select * from public.customers where id = $1", [id]).then((r) => r.rows[0]);

describe("customers", () => {
  test("numbers go C-00001, C-00002… and can't be set by the request", async () => {
    const a = await customer(await newCustomer(office, "أحمد خليل"));
    const b = await customer(await newCustomer(office, "ليلى حمدان"));
    assert.match(a.number, /^C-\d{5}$/);
    assert.equal(Number(b.number.slice(2)), Number(a.number.slice(2)) + 1);
    await assert.rejects(
      as(db, office, (tx) => tx.query("insert into public.customers (full_name, number) values ('سامي ناصر', 'C-99999')")),
      /permission denied/,
    );
  });

  test("past 99999 the number grows instead of being cut", async () => {
    await db.query("select setval('public.customer_number_seq', 99999)");
    const c = await customer(await newCustomer(office, "عميل كبير"));
    assert.equal(c.number, "C-100000");
  });

  test("the name is stored normalized for search: «أحمد عودة» = «احمد عوده»", async () => {
    const c = await customer(await newCustomer(office, "أحمد  عودة"));
    assert.equal(c.name_norm, "احمد عوده");
    const found = await as(db, office, (tx) =>
      one(tx, "select count(*)::int from public.customers where name_norm like '%' || public.normalize_ar($1) || '%'", ["احمد عوده"]),
    );
    assert.ok(found >= 1);
  });

  test("consent remembers when it was given, and clears when taken back", async () => {
    const id = await newCustomer(office, "هدى قاسم", { consent: true });
    const given = await customer(id);
    assert.ok(given.consent_at);
    await as(db, office, (tx) => tx.query("update public.customers set whatsapp_consent = false where id = $1", [id]));
    assert.equal((await customer(id)).consent_at, null);
    await assert.rejects(
      as(db, office, (tx) => tx.query("update public.customers set consent_at = now() where id = $1", [id])),
      /permission denied/,
    );
  });

  test("followup reads customers but can't add or edit them", async () => {
    const id = await newCustomer(office, "خالد منصور");
    const seen = await as(db, followup, (tx) => one(tx, "select full_name from public.customers where id = $1", [id]));
    assert.equal(seen, "خالد منصور");
    await assert.rejects(newCustomer(followup, "ممنوع"), /row-level security/);
    const changed = await as(db, followup, (tx) =>
      tx.query("update public.customers set full_name = 'تغيير' where id = $1", [id]).then((r) => r.affectedRows),
    );
    assert.equal(changed, 0);
  });

  test("not signed in, or a deactivated staff member: sees nothing", async () => {
    await newCustomer(office, "يوسف درويش");
    const anon = await as(db, "anon", (tx) => tx.query("select * from public.customers").catch((e) => e));
    assert.match(String(anon.message ?? ""), /permission denied/);
    const off = await as(db, inactive, (tx) => one(tx, "select count(*)::int from public.customers"));
    assert.equal(off, 0);
  });

  test("delete is refused, even with the secret key; archive needs a reason", async () => {
    const id = await newCustomer(office, "للأرشفة");
    await assert.rejects(asService(db, (tx) => tx.query("delete from public.customers where id = $1", [id])), /permission denied|not allowed/);
    await assert.rejects(
      as(db, office, (tx) => tx.query("select public.archive_record('public.customers', $1, '')", [id])),
      /reason is required/,
    );
    const ok = await as(db, office, (tx) => one(tx, "select public.archive_record('public.customers', $1, 'مكرر')", [id]));
    assert.equal(ok, true);
  });

  test("every change lands in the audit log", async () => {
    const id = await newCustomer(office, "سهى الأحمد");
    const n = await one(db, "select count(*)::int from public.audit_log where table_name = 'customers' and record_id = $1", [id]);
    assert.equal(n, 1);
  });
});

describe("phones", () => {
  test("only numbers with the country code (D-13)", async () => {
    const id = await newCustomer(office, "رنا سعيد");
    await assert.rejects(
      as(db, office, (tx) => tx.query("insert into public.customer_phones (customer_id, phone) values ($1, '0599123456')", [id])),
      /check constraint/,
    );
    await as(db, office, (tx) =>
      tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, '+970599123456', true)", [id]),
    );
  });

  test("one main number per customer, and no number twice", async () => {
    const id = await newCustomer(office, "عمر زيدان");
    const add = (phone, primary) =>
      as(db, office, (tx) =>
        tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, $3)", [id, phone, primary]),
      );
    await add("+970599000001", true);
    await assert.rejects(add("+970599000002", true), /customer_phones_one_primary/);
    await assert.rejects(add("+970599000001", false), /customer_phones_no_repeat/);
    await add("+970599000002", false);
  });
});

describe("identity numbers (D-28)", () => {
  let cust;
  before(async () => {
    cust = await newCustomer(office, "صاحب هوية");
    await as(db, office, (tx) => tx.query("select public.set_identity($1, 'national_id', $2)", [cust, "٤٠١-٢٣٤٥٦٧"]));
  });

  test("stored encrypted: no plain number anywhere in the row", async () => {
    const row = (await db.query("select * from public.customer_identities where customer_id = $1", [cust])).rows[0];
    assert.equal(row.last4, "4567");
    assert.ok(!Buffer.from(row.number_enc).toString("latin1").includes("401234567"));
    assert.notEqual(row.number_hash, "401234567");
  });

  test("the audit log hides the number and the hash", async () => {
    const data = await one(db, "select new_data from public.audit_log where table_name = 'customer_identities' order by at desc limit 1");
    assert.equal(data.number_enc, "[hidden]");
    assert.equal(data.number_hash, "[hidden]");
  });

  test("office sees the last 4 digits, but can't select the encrypted column", async () => {
    const last4 = await as(db, office, (tx) => one(tx, "select last4 from public.customer_identities where customer_id = $1", [cust]));
    assert.equal(last4, "4567");
    await assert.rejects(
      as(db, office, (tx) => tx.query("select number_enc from public.customer_identities")),
      /permission denied/,
    );
  });

  test("followup sees no identity rows at all", async () => {
    const n = await as(db, followup, (tx) => one(tx, "select count(*)::int from public.customer_identities"));
    assert.equal(n, 0);
    await assert.rejects(
      as(db, followup, (tx) => tx.query("select public.set_identity($1, 'national_id', '123456789')", [cust])),
      /not allowed/,
    );
  });

  test("writing directly to the table is refused: only set_identity()", async () => {
    await assert.rejects(
      as(db, office, (tx) =>
        tx.query("insert into public.customer_identities (customer_id, id_type, number_enc, number_hash, last4) values ($1, 'other', 'x', 'x', '1')", [cust]),
      ),
      /permission denied/,
    );
  });

  test("reveal with sensitive returns the number and is logged", async () => {
    const before = await one(db, "select count(*)::int from public.audit_log where action = 'reveal'");
    const res = await as(db, office, (tx) => one(tx, "select public.reveal_identity($1)", [cust]));
    assert.deepEqual(res, { ok: true, number: "401234567" });
    const after = await one(db, "select count(*)::int from public.audit_log where action = 'reveal'");
    assert.equal(after, before + 1);
  });

  test("reveal without sensitive is refused, and the refusal is logged too", async () => {
    const before = await one(db, "select count(*)::int from public.audit_log where action = 'reveal'");
    const res = await as(db, officeNoSensitive, (tx) => one(tx, "select public.reveal_identity($1)", [cust]));
    assert.deepEqual(res, { ok: false, code: "forbidden" });
    const log = await db.query("select reason, staff_id from public.audit_log where action = 'reveal' order by at desc limit 1");
    assert.equal(await one(db, "select count(*)::int from public.audit_log where action = 'reveal'"), before + 1);
    assert.match(log.rows[0].reason, /refused/);
    assert.equal(log.rows[0].staff_id, officeNoSensitive.staffId);
  });

  test("find by number works in any written form, without exposing it", async () => {
    const ids = await as(db, office, (tx) =>
      tx.query("select * from public.find_customers_by_identity($1) as id", ["401 234 567"]).then((r) => r.rows.map((x) => x.id)),
    );
    assert.deepEqual(ids, [cust]);
    const none = await as(db, followup, (tx) =>
      tx.query("select * from public.find_customers_by_identity($1) as id", ["401234567"]).then((r) => r.rows.length),
    );
    assert.equal(none, 0, "followup gets nothing from identities, not even a match (DATABASE.md, RLS summary)");
  });

  test("replacing the number keeps one row and updates the last 4", async () => {
    await as(db, owner, (tx) => tx.query("select public.set_identity($1, 'passport', 'p-998877')", [cust]));
    const rows = (await db.query("select id_type, last4 from public.customer_identities where customer_id = $1 and archived_at is null", [cust])).rows;
    assert.deepEqual(rows, [{ id_type: "passport", last4: "8877" }]);
  });

  test("the key can't be read by staff", async () => {
    await assert.rejects(as(db, owner, (tx) => tx.query("select public.identity_key()")), /permission denied/);
    await assert.rejects(as(db, owner, (tx) => tx.query("select * from vault.decrypted_secrets")), /permission denied/);
  });
});

describe("referral sources", () => {
  test("office adds one; the same name twice (any spelling) is refused; followup can't add", async () => {
    await as(db, office, (tx) => tx.query("insert into public.referral_sources (name) values ('أبو سامي')"));
    await assert.rejects(
      as(db, office, (tx) => tx.query("insert into public.referral_sources (name) values ('ابو سامي')")),
      /referral_sources_name_key/,
    );
    await assert.rejects(
      as(db, followup, (tx) => tx.query("insert into public.referral_sources (name) values ('إعلان')")),
      /row-level security/,
    );
  });

  test("a customer as the source must be kind 'customer'", async () => {
    const who = await newCustomer(office, "المُحيل");
    await assert.rejects(
      as(db, office, (tx) => tx.query("insert into public.referral_sources (name, kind, customer_id) values ('غلط', 'ad', $1)", [who])),
      /referral_sources_customer_kind/,
    );
    await as(db, office, (tx) =>
      tx.query("insert into public.referral_sources (name, kind, customer_id) values ('المحيل', 'customer', $1)", [who]),
    );
  });
});

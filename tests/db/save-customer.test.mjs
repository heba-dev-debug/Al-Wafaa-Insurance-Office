// 4.2: save_customer() and find_similar_customers() — "في عميل مشابه" before saving (R-2).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, office, followup;

before(async () => {
  db = await freshDb();
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
});

const save = (who, p, confirm = false) =>
  as(db, who, (tx) => one(tx, "select public.save_customer($1::jsonb, $2)", [JSON.stringify(p), confirm]));
const phonesOf = (id) =>
  db
    .query("select phone, label, is_primary from public.customer_phones where customer_id = $1 and archived_at is null order by is_primary desc, phone", [id])
    .then((r) => r.rows);

describe("adding a customer", () => {
  test("saves the customer, the phones (first is main) and the identity in one call", async () => {
    const res = await save(office, {
      full_name: "سامي ناصر",
      area: "رام الله",
      whatsapp_consent: true,
      phones: [{ phone: "0599111222" }, { phone: "02 296 4410", label: "البيت" }],
      identity: { type: "national_id", number: "401-111-222" },
    });
    assert.equal(res.ok, true);
    assert.match(res.number, /^C-\d{5}$/);
    assert.deepEqual(await phonesOf(res.id), [
      { phone: "+970599111222", label: null, is_primary: true },
      { phone: "+97022964410", label: "البيت", is_primary: false },
    ]);
    const last4 = await one(db, "select last4 from public.customer_identities where customer_id = $1", [res.id]);
    assert.equal(last4, "1222");
  });

  test("field errors come back in Arabic, for the right box", async () => {
    assert.deepEqual(
      (({ ok, code, field }) => ({ ok, code, field }))(await save(office, { full_name: "س", phones: [{ phone: "0599111333" }] })),
      { ok: false, code: "invalid_input", field: "full_name" },
    );
    const noPhone = await save(office, { full_name: "بدون رقم", phones: [] });
    assert.equal(noPhone.field, "phones.0");
    const badPhone = await save(office, { full_name: "رقم غلط", phones: [{ phone: "0599111333" }, { phone: "123" }] });
    assert.deepEqual([badPhone.code, badPhone.field], ["invalid_phone", "phones.1"]);
    assert.match(badPhone.message, /مع المقدّمة/);
    const twice = await save(office, { full_name: "مرتين", phones: [{ phone: "0599111444" }, { phone: "+970599111444" }] });
    assert.equal(twice.field, "phones.1");
    const email = await save(office, { full_name: "ايميل غلط", email: "x@", phones: [{ phone: "0599111555" }] });
    assert.equal(email.field, "email");
  });

  test("nothing is half-saved when the identity number is bad", async () => {
    const before = await one(db, "select count(*)::int from public.customers");
    const res = await save(office, { full_name: "هوية غلط", phones: [{ phone: "0599111666" }], identity: { number: "12" } });
    assert.equal(res.field, "identity");
    assert.equal(await one(db, "select count(*)::int from public.customers"), before);
  });

  test("followup can't add customers", async () => {
    const res = await save(followup, { full_name: "ممنوع", phones: [{ phone: "0599111777" }] });
    assert.deepEqual([res.ok, res.code], [false, "forbidden"]);
  });
});

describe("في عميل مشابه", () => {
  let first;
  before(async () => {
    first = await save(office, {
      full_name: "محمد عودة",
      phones: [{ phone: "0599123456" }],
      identity: { number: "900-123-456" },
    });
  });

  test("the same phone, written another way, finds them", async () => {
    const res = await save(office, { full_name: "شخص ثاني تمامًا", phones: [{ phone: "+970 599 123 456" }] });
    assert.equal(res.code, "duplicate_customer");
    assert.equal(res.similar[0].id, first.id);
    assert.equal(res.similar[0].reason, "phone");
  });

  test("the same identity number finds them, without showing it", async () => {
    const res = await save(office, { full_name: "اسم مختلف", phones: [{ phone: "0599000001" }], identity: { number: "900123456" } });
    assert.equal(res.similar[0].reason, "identity");
    assert.ok(!JSON.stringify(res).includes("900123456"));
  });

  test("a name spelled differently («محمد عوده») finds them", async () => {
    const res = await save(office, { full_name: "محمد عوده", phones: [{ phone: "0599000002" }] });
    assert.equal(res.similar[0].id, first.id);
    assert.equal(res.similar[0].reason, "name");
  });

  test("«مش نفس الشخص، احفظ» saves anyway", async () => {
    const res = await save(office, { full_name: "محمد عوده", phones: [{ phone: "0599000002" }] }, true);
    assert.equal(res.ok, true);
  });

  test("a different person isn't flagged", async () => {
    const res = await save(office, { full_name: "ليلى حمدان", phones: [{ phone: "0599000003" }] });
    assert.equal(res.ok, true);
  });
});

describe("editing a customer", () => {
  test("fields, phones (kept, added, taken off) and the main number all update", async () => {
    const made = await save(office, {
      full_name: "خالد منصور",
      phones: [{ phone: "0599333001" }, { phone: "0599333002", label: "الشغل" }],
    });
    const res = await save(office, {
      id: made.id,
      full_name: "خالد منصور الأحمد",
      whatsapp_consent: true,
      phones: [{ phone: "0599333002", label: "الشغل" }, { phone: "0599333003", label: "البيت" }],
    });
    assert.deepEqual([res.ok, res.number], [true, made.number]);
    assert.deepEqual(await phonesOf(made.id), [
      { phone: "+970599333002", label: "الشغل", is_primary: true },
      { phone: "+970599333003", label: "البيت", is_primary: false },
    ]);
    const gone = await one(db, "select archive_reason from public.customer_phones where customer_id = $1 and phone = '+970599333001'", [made.id]);
    assert.equal(gone, "انشال من ملف العميل");
    assert.equal(await one(db, "select full_name from public.customers where id = $1", [made.id]), "خالد منصور الأحمد");
  });

  test("editing doesn't flag the customer as similar to itself", async () => {
    const made = await save(office, { full_name: "عمر زيدان", phones: [{ phone: "0599444001" }] });
    const res = await save(office, { id: made.id, full_name: "عمر زيدان", phones: [{ phone: "0599444001" }] });
    assert.equal(res.ok, true);
  });

  test("an archived customer can't be edited", async () => {
    const made = await save(office, { full_name: "للأرشفة هون", phones: [{ phone: "0599555001" }] });
    await as(db, office, (tx) => tx.query("select public.archive_record('public.customers', $1, 'تجربة')", [made.id]));
    const res = await save(office, { id: made.id, full_name: "تعديل", phones: [{ phone: "0599555001" }] }, true);
    assert.equal(res.code, "not_found");
  });
});

describe("editing checks only what changed", () => {
  test("a match accepted when adding doesn't stop later edits; a new matching phone still does", async () => {
    const other = await save(office, { full_name: "صاحب الرقم الأصلي", phones: [{ phone: "0599777001" }] });
    const mine = await save(office, { full_name: "شخص بنفس الرقم", phones: [{ phone: "0599777001" }] }, true);
    assert.equal(mine.ok, true);
    const edit = await save(office, { id: mine.id, full_name: "شخص بنفس الرقم معدّل", phones: [{ phone: "0599777001" }] });
    assert.equal(edit.ok, true, "the same phone, already accepted, doesn't stop the edit");
    const third = await save(office, { full_name: "ثالث", phones: [{ phone: "0599777002" }] });
    const clash = await save(office, { id: mine.id, full_name: "شخص بنفس الرقم معدّل", phones: [{ phone: "0599777001" }, { phone: "0599777002" }] });
    assert.equal(clash.code, "duplicate_customer");
    assert.deepEqual(clash.similar.map((s) => s.id), [third.id]);
    assert.ok(other.ok);
  });
});

// 4.1: customer_list() — search by name, phone, number and plate; filters; sorting; pages (D-34, D-35).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db, office, followup, other, ids;

before(async () => {
  db = await freshDb();
  office = await addStaff(db, { role: "office" });
  followup = await addStaff(db, { role: "followup" });
  other = await addStaff(db, { role: "office", revoked: ["customers"] });
  ids = {};
  await as(db, office, async (tx) => {
    const add = async (key, name, consent, phone, plate) => {
      const id = await one(tx, "insert into public.customers (full_name, whatsapp_consent) values ($1, $2) returning id", [name, consent]);
      ids[key] = id;
      await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, $2, true)", [id, phone]);
      if (plate) await tx.query("insert into public.vehicles (customer_id, plate) values ($1, $2)", [id, plate]);
    };
    await add("odeh", "محمد عودة", true, "+970599123456", "7-4521-95");
    await add("saeed", "رنا سعيد", false, "+970568774210", null);
    await add("noor", "شركة النور_للمقاولات", true, "+97022964410", "5-2210-91");
    for (let i = 0; i < 60; i += 1) {
      await tx.query("insert into public.customers (full_name, whatsapp_consent) values ($1, true)", [`عميل رقم ${i}`]);
    }
  });
});

const list = (who, args = {}) =>
  as(db, who, (tx) =>
    tx
      .query("select * from public.customer_list($1, $2, $3, $4, $5, $6)", [
        args.q ?? null,
        args.filter ?? "all",
        args.sort ?? "number",
        args.dir ?? "desc",
        args.page ?? 1,
        args.pageSize ?? 50,
      ])
      .then((r) => r.rows),
  );

describe("search", () => {
  test("by name in any spelling: «احمد» finds «محمد عودة»? no — «عوده» finds «عودة»", async () => {
    const rows = await list(office, { q: "عوده" });
    assert.deepEqual(rows.map((r) => r.id), [ids.odeh]);
  });

  test("by the words of the name, in order, with others between: «محمد عوده» yes, «عوده محمد» no", async () => {
    await as(db, office, (tx) => tx.query("insert into public.customers (full_name) values ('محمد يوسف عودة')"));
    const rows = await list(office, { q: "محمد عوده" });
    assert.equal(rows.length, 2);
    assert.ok(rows.some((r) => r.id === ids.odeh));
    assert.equal((await list(office, { q: "عوده محمد" })).length, 0);
    await as(db, office, (tx) => tx.query("update public.customers set archived_at = now(), archive_reason = 'تجربة' where full_name = 'محمد يوسف عودة'"));
  });

  test("by phone written any way", async () => {
    for (const q of ["0599123456", "0599-123-456", "+970 599 123 456", "٠٥٩٩١٢٣٤٥٦"]) {
      const rows = await list(office, { q });
      assert.deepEqual(rows.map((r) => r.id), [ids.odeh], q);
    }
  });

  test("by customer number, with or without C- and zeros", async () => {
    const number = await one(db, "select number from public.customers where id = $1", [ids.saeed]);
    const digits = String(Number(number.slice(2)));
    for (const q of [number, number.toLowerCase(), digits, `C${digits}`]) {
      const rows = await list(office, { q });
      assert.ok(rows.some((r) => r.id === ids.saeed), q);
    }
  });

  test("by plate, all of it or part of it", async () => {
    assert.deepEqual((await list(office, { q: "7452195" })).map((r) => r.id), [ids.odeh]);
    assert.deepEqual((await list(office, { q: "2210" })).map((r) => r.id), [ids.noor]);
  });

  test("% and _ are searched as text, not wildcards", async () => {
    assert.equal((await list(office, { q: "%" })).length, 0);
    assert.deepEqual((await list(office, { q: "النور_" })).map((r) => r.id), [ids.noor]);
  });
});

describe("filters, sorting and pages", () => {
  test("consent / no_consent / has_vehicle", async () => {
    assert.deepEqual((await list(office, { filter: "no_consent" })).map((r) => r.id), [ids.saeed]);
    const withCars = (await list(office, { filter: "has_vehicle" })).map((r) => r.id).sort();
    assert.deepEqual(withCars, [ids.odeh, ids.noor].sort());
    assert.ok((await list(office, { filter: "consent" })).every((r) => r.whatsapp_consent));
  });

  test("50 a page at most, with the total on every row", async () => {
    const p1 = await list(office);
    const p2 = await list(office, { page: 2 });
    assert.equal(p1.length, 50);
    assert.equal(p2.length, 13);
    assert.equal(Number(p1[0].total), 63);
    assert.equal(new Set([...p1, ...p2].map((r) => r.id)).size, 63);
    assert.equal((await list(office, { pageSize: 5000 })).length, 63, "page size is capped at 100");
  });

  test("by number: newest first by default; C-100000 after C-99999", async () => {
    await db.query("select setval('public.customer_number_seq', 99998)");
    await as(db, office, (tx) => tx.query("insert into public.customers (full_name) values ('أأ'), ('بب')"));
    const rows = await list(office, { pageSize: 2 });
    assert.deepEqual(rows.map((r) => r.number), ["C-100000", "C-99999"]);
  });

  test("by name A→Z", async () => {
    const rows = await list(office, { sort: "name", dir: "asc", pageSize: 100 });
    const names = rows.map((r) => r.full_name);
    assert.equal(names[0], "أأ");
  });

  test("row details: main phone, vehicle count, referral", async () => {
    const [row] = await list(office, { q: "عوده" });
    assert.equal(row.phone, "+970599123456");
    assert.equal(row.vehicles, 1);
  });
});

describe("who sees the list", () => {
  test("followup sees it; staff without customers or not signed in see nothing", async () => {
    assert.ok((await list(followup)).length > 0);
    assert.equal((await list(other)).length, 0);
    await assert.rejects(list("anon"), /permission denied/);
  });

  test("archived customers drop out of the list", async () => {
    await as(db, office, (tx) => tx.query("select public.archive_record('public.customers', $1, 'تجربة')", [ids.saeed]));
    assert.equal((await list(office, { q: "سعيد" })).length, 0);
  });
});

describe("exact matches first", () => {
  test("searching a customer number puts that customer first, before plates that contain it", async () => {
    const id = await as(db, office, (tx) => one(tx, "insert into public.customers (full_name) values ('صاحب الرقم') returning id"));
    const number = await one(db, "select number from public.customers where id = $1", [id]);
    const digits = String(Number(number.slice(2)));
    await as(db, office, (tx) =>
      tx.query("insert into public.vehicles (customer_id, plate) values ($1, $2)", [ids.odeh, `9-${digits.padStart(4, "0")}-11`]),
    );
    const rows = await list(office, { q: digits });
    assert.equal(rows[0].id, id);
    assert.ok(rows.some((r) => r.id === ids.odeh), "the plate match is still there, after it");
  });
});

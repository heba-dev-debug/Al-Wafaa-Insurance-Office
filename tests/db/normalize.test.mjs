// 1.2: normalize_ar, normalize_phone, normalize_plate (D-13, D-34).

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, freshDb, one } from "./harness.mjs";

let db;
before(async () => {
  db = await freshDb();
});

const call = (fn, value) => one(db, `select public.${fn}($1)`, [value]);

describe("normalize_ar (D-34)", () => {
  test("«أحمد عودة» and «احمد عوده» are the same", async () => {
    assert.equal(await call("normalize_ar", "أحمد عودة"), await call("normalize_ar", "احمد عوده"));
  });

  const cases = [
    ["إبراهيم", "ابراهيم"],
    ["آمال", "امال"],
    ["مصطفى", "مصطفي"],
    ["مُحَمَّد", "محمد"],
    ["محـــمد", "محمد"],
    ["  سامي   أبو   علي  ", "سامي ابو علي"],
    ["فاطمة\tالزهراء", "فاطمه الزهراء"],
    ["عمارة ٢٣", "عماره 23"],
    ["Ahmad ODEH", "ahmad odeh"],
  ];
  for (const [input, expected] of cases) {
    test(`«${input.trim()}» → «${expected}»`, async () => {
      assert.equal(await call("normalize_ar", input), expected);
    });
  }

  test("empty and null stay null", async () => {
    assert.equal(await call("normalize_ar", "   "), null);
    assert.equal(await call("normalize_ar", null), null);
  });
});

describe("normalize_phone (D-13)", () => {
  const cases = [
    ["0599123456", "+970599123456"],
    ["059-912-3456", "+970599123456"],
    ["0569 123 456", "+970569123456"],
    ["599123456", "+970599123456"],
    ["٠٥٩٩١٢٣٤٥٦", "+970599123456"],
    ["00970599123456", "+970599123456"],
    ["+970 599 123 456", "+970599123456"],
    ["970599123456", "+970599123456"],
    ["+9700599123456", "+970599123456"],
    ["0521234567", "+972521234567"],
    ["0541234567", "+972541234567"],
    ["972541234567", "+972541234567"],
    ["022345678", "+97022345678"],
    ["(02) 234-5678", "+97022345678"],
    ["+962791234567", "+962791234567"],
  ];
  for (const [input, expected] of cases) {
    test(`${input} → ${expected}`, async () => {
      assert.equal(await call("normalize_phone", input), expected);
    });
  }

  const bad = ["", "123", "05991234", "abc", "+97059", "0599123456789"];
  for (const input of bad) {
    test(`«${input}» isn't a phone → null (goes to review)`, async () => {
      assert.equal(await call("normalize_phone", input), null);
    });
  }

  test("every result passes is_e164", async () => {
    for (const [input] of cases) {
      assert.equal(await one(db, "select public.is_e164(public.normalize_phone($1))", [input]), true);
    }
  });
});

describe("normalize_plate (D-34)", () => {
  test("7-4521-95 → 7452195", async () => {
    assert.equal(await call("normalize_plate", "7-4521-95"), "7452195");
  });
  test("spaces and Arabic digits", async () => {
    assert.equal(await call("normalize_plate", "٧ ٤٥٢١ ٩٥"), "7452195");
  });
  test("nothing left → null", async () => {
    assert.equal(await call("normalize_plate", "-- "), null);
  });
});

describe("usable by the app", () => {
  test("staff can call them, visitors can't", async () => {
    const office = await addStaff(db, { role: "office" });
    assert.equal(await as(db, office, (tx) => one(tx, "select public.normalize_plate('1-2')")), "12");
    await assert.rejects(as(db, "anon", (tx) => tx.query("select public.normalize_plate('1-2')")), /permission denied/);
  });

  test("they work inside an index (immutable)", async () => {
    await db.exec(`
      create table public.idx_check (name text, phone text, plate text);
      create index on public.idx_check (public.normalize_ar(name));
      create index on public.idx_check (public.normalize_phone(phone));
      create index on public.idx_check (public.normalize_plate(plate));
      drop table public.idx_check;
    `);
  });
});

// 8.4: the import's checks (D-31, DATA-IMPORT.md 4 and 5). Dates, amounts and phones as offices
// write them; every problem in Arabic with its field; the money's three numbers never guessed;
// what is repeated in the file or already in the system; corrections and decisions by a person.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, importer;

const MAPPING = {
  "اسم الزبون": "name",
  جوال: "phone",
  هوية: "national_id",
  المنطقة: "area",
  "رقم السيارة": "plate",
  النوع: "insurance_type",
  الشركة: "company",
  "رقم البوليصة": "policy_number",
  يبدأ: "starts_on",
  ينتهي: "expires_on",
  المطلوب: "premium",
  المدفوع: "paid",
  الباقي: "remaining",
  ملاحظة: "ignore",
};

// Names have no digits: a digit in the name cell starts the notes (20261115120000_import_ledger.sql).
const arabicLetters = (n) => [...String(n)].map((d) => "ابتثجحخدذر"[d]).join("");

let seq = 0;
const row = (over = {}) => {
  seq += 1;
  return {
    "اسم الزبون": `زبون تجريبي ${arabicLetters(seq)}`,
    جوال: `0599${String(100000 + seq).slice(-6)}`,
    "رقم السيارة": `7-${String(10000 + seq).slice(-4)}-95`,
    النوع: "سيارة شامل",
    الشركة: "التكافل",
    "رقم البوليصة": `PL-${seq}`,
    يبدأ: "01/11/2026",
    ينتهي: "01/11/2027",
    المطلوب: "1,250",
    المدفوع: "250",
    الباقي: "1000",
    ...over,
  };
};

/** Makes a job with these rows and checks it, 2 rows a call to cross the batches. */
async function check(rows, who = importer, mapping = MAPPING) {
  const job = await as(db, who, (tx) =>
    one(
      tx,
      `insert into public.import_jobs (file_name, file_sha256, file_size, mapping, totals)
       values ('test.xlsx', $1, 100, $2, $3) returning id`,
      ["b".repeat(64), mapping, { rows: rows.length }],
    ),
  );
  for (const [i, raw] of rows.entries()) {
    await as(db, who, (tx) => tx.query("insert into public.import_rows (job_id, row_no, raw) values ($1, $2, $3)", [job, i + 2, raw]));
  }
  let after = 0;
  for (;;) {
    const res = await as(db, who, (tx) => one(tx, "select public.import_validate($1, $2, 2)", [job, after]));
    if (res.done) break;
    after = res.last_row;
  }
  return job;
}

const rowsOf = async (job) =>
  (await db.query("select id, row_no, status, parsed, issues, resolution from public.import_rows where job_id = $1 order by row_no", [job])).rows;
const messages = (r) => r.issues.map((i) => i.message);

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner", mfa: false });
  office = await addStaff(db, { role: "office" });
  importer = await addStaff(db, { role: "office", extra: ["import"] });
  await as(db, owner, async (tx) => {
    await tx.query("insert into public.insurance_companies (name) values ('التكافل')");
    await tx.query("insert into public.insurance_types (name, subject) values ('سيارة شامل', 'vehicle'), ('صحي', 'none'), ('منزل', 'property')");
  });
});

describe("reading values", () => {
  const date = (s) => one(db, "select row_to_json(x) from public.import_parse_date($1) x", [s]);
  const amount = (s) => one(db, "select row_to_json(x) from public.import_parse_amount($1) x", [s]);
  const phones = (a, b = null) => one(db, "select row_to_json(x) from public.import_parse_phones($1, $2) x", [a, b]);

  test("dates: day first, Excel numbers, ISO, two-digit years, Arabic digits", async () => {
    assert.equal((await date("03/04/2026")).d, "2026-04-03");
    assert.equal((await date("3-4-26")).d, "2026-04-03");
    assert.equal((await date("2026-10-19")).d, "2026-10-19");
    assert.equal((await date("2026-10-19T00:00:00.000Z")).d, "2026-10-19");
    assert.equal((await date("46314")).d, "2026-10-19");
    assert.equal((await date("١٩/١٠/٢٠٢٦")).d, "2026-10-19");
    assert.equal((await date("")).d, null);
  });

  test("a date that doesn't exist or can't be read says so", async () => {
    assert.match((await date("31/02/2026")).err, /تاريخ مش موجود/);
    assert.equal((await date("13/13/2026")).err, "تاريخ مش موجود");
    assert.equal((await date("بكرا")).err, "تاريخ مش مفهوم");
    assert.equal((await date("01/01/1900")).err, "السنة مش منطقية");
  });

  test("amounts: commas, shekel signs, Arabic digits; never negative or rounded", async () => {
    assert.equal((await amount("1,250")).amt, 1250);
    assert.equal((await amount("₪1250.5")).amt, 1250.5);
    assert.equal((await amount("١٢٥٠ شيكل")).amt, 1250);
    assert.equal((await amount("1250.500")).amt, 1250.5);
    assert.equal((await amount("-5")).err, "المبلغ سالب");
    assert.equal((await amount("333.3333")).err, "المبلغ فيه أكثر من خانتين بعد الفاصلة");
    assert.equal((await amount("ألف")).err, "مبلغ مش مفهوم");
  });

  test("phones: several in a cell, with spaces, the bad part kept as written", async () => {
    assert.deepEqual((await phones("0599 123 456 / 0568774210")).phones, ["+970599123456", "+970568774210"]);
    assert.deepEqual((await phones("0599123456 0528774210")).phones, ["+970599123456", "+972528774210"]);
    assert.deepEqual((await phones("0599123456", "0599123456")).phones, ["+970599123456"]);
    const res = await phones("059912");
    assert.deepEqual(res.phones, []);
    assert.deepEqual(res.bad, ["059912"]);
  });
});

describe("checking rows", () => {
  test("a good row is valid, parsed with the policy and the money", async () => {
    const job = await check([row()]);
    const [r] = await rowsOf(job);
    assert.equal(r.status, "valid", JSON.stringify(r.issues));
    assert.equal(r.parsed.due, "1250.00");
    assert.equal(r.parsed.paid, "250.00");
    assert.equal(r.parsed.currency, "ILS");
    assert.equal(r.parsed.starts_on, "2026-11-01");
    assert.ok(r.parsed.type_id && r.parsed.company_id);
    assert.equal(await one(db, "select status from public.import_jobs where id = $1", [job]), "review");
  });

  test("errors say what and where, in Arabic; the database fixes what it can and leaves out the rest (24/11)", async () => {
    const job = await check([
      row({ "اسم الزبون": "", جوال: "059912" }),
      row({ ينتهي: "31/02/2027" }),
      row({ النوع: "تأمين فضائي" }),
      row({ "رقم السيارة": "" }),
      row({ المدفوع: "-5" }),
    ]);
    const rs = await rowsOf(job);
    // Fixed on its own: a placeholder name, no phone, and what was wrong still said.
    assert.equal(rs[0].status, "valid");
    assert.equal(rs[0].resolution, null);
    assert.equal(rs[0].parsed.name, "بدون اسم (صف 2)");
    assert.ok(messages(rs[0]).includes("اتصلّح لحاله: الاسم فاضي"));
    const phone = rs[0].issues.find((i) => i.message === "اتصلّح لحاله: رقم الموبايل ناقص أو غلط");
    assert.equal(phone.value, "059912");
    // Can't be fixed: the error as it was, left out, and said so.
    for (const r of rs.slice(1, 4)) {
      assert.equal(r.status, "error");
      assert.equal(r.resolution, "skip");
      assert.match(messages(r).at(-1), /^انستبعد لحاله/);
    }
    assert.equal(rs[1].issues[0].field, "expires_on");
    assert.match(messages(rs[1])[0], /تاريخ مش موجود/);
    assert.equal(messages(rs[2])[0], "نوع التأمين مش موجود بالإعدادات");
    assert.equal(messages(rs[3])[0], "هالنوع بدّه رقم سيارة");
    assert.equal(rs[4].status, "valid");
    assert.ok(messages(rs[4]).includes("اتصلّح لحاله: المبلغ سالب"));
  });

  test("the money's three numbers disagree: a conflict with all three, nothing guessed", async () => {
    const job = await check([
      row({ المطلوب: "1000", المدفوع: "300", الباقي: "800" }),
      row({ المطلوب: "1000", المدفوع: "1200", الباقي: "" }),
      row({ المطلوب: "", المدفوع: "300", الباقي: "" }),
    ]);
    const rs = await rowsOf(job);
    assert.equal(rs[0].status, "conflict");
    assert.equal(rs[0].issues[0].value, "المطلوب 1000.00، المدفوع 300.00، الباقي 800.00");
    assert.equal(rs[0].parsed.due, null);
    // Left out on its own (24/11), and said so after the reason.
    const reasons = (r) => messages(r).filter((m) => !m.startsWith("انستبعد لحاله"));
    assert.deepEqual(reasons(rs[1]), ["المدفوع أكثر من المستحق"]);
    assert.deepEqual(reasons(rs[2]), ["في مدفوع بدون مطلوب"]);
  });

  test("what is worked out is said: paid from what's left, the start a year before the end", async () => {
    const job = await check([row({ المدفوع: "", الباقي: "1000", يبدأ: "" })]);
    const [r] = await rowsOf(job);
    assert.equal(r.status, "valid");
    assert.equal(r.parsed.paid, "250.00");
    assert.equal(r.parsed.starts_on, "2026-11-01");
    assert.deepEqual(messages(r), ["تاريخ البداية مش مكتوب: اعتبرناه قبل سنة من الانتهاء"]);
    assert.equal(r.issues[0].level, "warning");
  });

  test("repeated in the file: the same row, the same policy", async () => {
    const same = row();
    const job = await check([same, same, row({ "رقم البوليصة": same["رقم البوليصة"] })]);
    const rs = await rowsOf(job);
    assert.equal(rs[0].status, "valid");
    assert.equal(rs[1].status, "duplicate");
    assert.ok(messages(rs[1]).includes("الصف مكرر (زي الصف 2)"));
    assert.equal(rs[2].status, "duplicate");
    assert.ok(messages(rs[2]).includes("نفس البوليصة بالصف 2"));
  });

  test("already in the system: the customer by phone", async () => {
    const custId = await as(db, owner, async (tx) => {
      const id = await one(tx, "insert into public.customers (full_name) values ('زبون قديم') returning id");
      await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, '+970599777777', true)", [id]);
      return id;
    });
    const job = await check([row({ جوال: "0599777777" })]);
    const [r] = await rowsOf(job);
    assert.equal(r.status, "duplicate");
    assert.equal(r.parsed.match.customer_id, custId);
    const number = await one(db, "select number from public.customers where id = $1", [custId]);
    assert.deepEqual(messages(r), [`نفس الموبايل لعميل موجود ${number} (زبون قديم)`]);
  });

  test("the rows that arrived must be every row read", async () => {
    const job = await as(db, importer, (tx) =>
      one(
        tx,
        `insert into public.import_jobs (file_name, file_sha256, file_size, mapping, totals)
         values ('x.xlsx', $1, 10, $2, '{"rows": 3}') returning id`,
        ["c".repeat(64), MAPPING],
      ),
    );
    await as(db, importer, (tx) => tx.query("insert into public.import_rows (job_id, row_no, raw) values ($1, 2, $2)", [job, row()]));
    await assert.rejects(as(db, importer, (tx) => tx.query("select public.import_validate($1)", [job])), /invalid_input/);
  });

  test("the mapping: known fields, each once, and the name", async () => {
    await assert.rejects(check([row()], importer, { "اسم الزبون": "name", جوال: "phone", ثاني: "phone" }), /invalid_input/);
    await assert.rejects(check([row()], importer, { جوال: "phone" }), /invalid_input/);
    await assert.rejects(check([row()], importer, { "اسم الزبون": "name", x: "password" }), /invalid_input/);
  });

  test("the file's money is added up as read, by currency", async () => {
    const job = await check([row({ المطلوب: "1000", المدفوع: "400", الباقي: "600" }), row({ المطلوب: "500.50", المدفوع: "0", الباقي: "500.50" })]);
    const sums = await one(db, "select sums from public.import_jobs where id = $1", [job]);
    assert.equal(sums.rows, 2);
    assert.deepEqual(sums.by_currency.ILS, { due: "1500.50", paid: "400.00", remaining: "1100.50" });
  });

  test("only the import permission checks", async () => {
    const job = await check([row()]);
    await assert.rejects(as(db, office, (tx) => tx.query("select public.import_validate($1)", [job])), /forbidden/);
  });
});

describe("a person's corrections and decisions", () => {
  test("a correction wins over the cell, raw stays, the row is checked again and logged", async () => {
    const job = await check([row({ ينتهي: "31/02/2027" })]);
    const [r] = await rowsOf(job);
    assert.equal(r.status, "error");
    assert.equal(r.resolution, "skip");
    const logCount = () =>
      one(db, "select count(*)::int from public.audit_log where table_name = 'import_rows' and record_id = $1 and staff_id = $2", [r.id, importer.staffId]);
    // The database's own decision is logged too (D-17).
    const logBefore = await logCount();
    const res = await as(db, importer, (tx) => one(tx, "select public.import_fix_row($1, $2)", [r.id, { expires_on: "01/03/2027" }]));
    assert.equal(res.status, "valid");
    const after = await one(db, "select row_to_json(x) from public.import_rows x where id = $1", [r.id]);
    assert.equal(after.raw["ينتهي"], "31/02/2027");
    assert.equal(after.parsed.expires_on ?? after.parsed.expiresOn, "2027-03-01");
    // The database had left it out; the person's correction brings it back.
    assert.equal(after.resolution, null);
    assert.ok((await logCount()) > logBefore);
    // A null takes the correction back to Excel.
    const back = await as(db, importer, (tx) => one(tx, "select public.import_fix_row($1, $2)", [r.id, { expires_on: null }]));
    assert.equal(back.status, "error");
  });

  test("a correction of the money keeps what Excel said for the reconciliation", async () => {
    const job = await check([row({ المطلوب: "1000", المدفوع: "300", الباقي: "800" })]);
    const [r] = await rowsOf(job);
    const res = await as(db, importer, (tx) => one(tx, "select public.import_fix_row($1, $2)", [r.id, { remaining: "700" }]));
    assert.equal(res.status, "valid");
    assert.equal(res.parsed.due, "1000.00");
    assert.equal(res.parsed.orig.due, null);
  });

  test("unknown fields can't be corrected", async () => {
    const job = await check([row()]);
    const [r] = await rowsOf(job);
    await assert.rejects(as(db, importer, (tx) => tx.query("select public.import_fix_row($1, $2)", [r.id, { status: "valid" }])), /invalid_input/);
  });

  test("decisions: skip anything; new or merge only for a duplicate, into a live customer", async () => {
    const custId = await as(db, owner, async (tx) => {
      const id = await one(tx, "insert into public.customers (full_name) values ('زبون مكرر') returning id");
      await tx.query("insert into public.customer_phones (customer_id, phone, is_primary) values ($1, '+970599888888', true)", [id]);
      return id;
    });
    const job = await check([row({ جوال: "0599888888" }), row({ جوال: "059912" })]);
    const [dup, bad] = await rowsOf(job);
    const resolve = (id, res) => as(db, importer, (tx) => tx.query("select public.import_resolve_row($1, $2)", [id, res]));
    await assert.rejects(resolve(bad.id, "new"), /invalid_input/);
    await resolve(bad.id, "skip");
    await assert.rejects(resolve(dup.id, "merge:00000000-0000-0000-0000-000000000000"), /not_found/);
    await resolve(dup.id, `merge:${custId}`);
    assert.equal(await one(db, "select resolution from public.import_rows where id = $1", [dup.id]), `merge:${custId}`);
    // Checking again keeps decisions that still fit.
    await as(db, importer, (tx) => tx.query("select public.import_validate($1, 0, 500)", [job]));
    const rs = await rowsOf(job);
    assert.equal(rs[0].resolution, `merge:${custId}`);
    assert.equal(rs[1].resolution, "skip");
  });

  test("staff can't write a decision straight into the table", async () => {
    const job = await check([row()]);
    const [r] = await rowsOf(job);
    await assert.rejects(
      as(db, importer, (tx) => tx.query("update public.import_rows set resolution = 'skip' where id = $1", [r.id])),
      /permission denied/,
    );
  });

  test("the secret key can't skip the checks either: no access without a person", async () => {
    const job = await check([row()]);
    await assert.rejects(asService(db, (tx) => tx.query("select public.import_validate($1)", [job])), /permission denied/);
  });
});

// The office's receivables ledger (8.1): the name cell carries receipt and page numbers, phones
// and remarks; the phone column sometimes holds a date or a relative; the extra columns are old
// dates. Fake names and numbers only (D-32).
describe("an old receivables ledger", () => {
  const LEDGER = {
    "رقم الصفحة": "notes",
    "الأسم للمؤمن": "name",
    "التاريخ للتامين": "due_on",
    " المبلغ ": "premium",
    الهاتف: "phone",
    "عمود 7": "notes",
    "عمود 8": "notes",
  };
  const split = (s) => one(db, "select row_to_json(x) from public.import_split_name($1) x", [s]);

  test("the name is what comes before the first number, sign or note word", async () => {
    assert.deepEqual(await split("سامي فؤاد الخطيب 1596ص4+0599111222 واصل كاش"), {
      name: "سامي فؤاد الخطيب",
      rest: "1596ص4+0599111222 واصل كاش",
    });
    assert.deepEqual(await split("رامي عادل الحسن ص5"), { name: "رامي عادل الحسن", rest: "ص5" });
    assert.deepEqual(await split("نادر سليم الأحمد+شادي سليم الأحمد"), { name: "نادر سليم الأحمد", rest: "+شادي سليم الأحمد" });
    assert.deepEqual(await split("وليد كامل عيسى واصل كاش محترم"), { name: "وليد كامل عيسى", rest: "واصل كاش محترم" });
    assert.deepEqual(await split("  جميل   منصور  "), { name: "جميل منصور", rest: null });
    assert.deepEqual(await split("123 بدون اسم"), { name: "123 بدون اسم", rest: null });
  });

  test("a ledger row: phones from the name cell, the rest and the extra columns in the notes", async () => {
    const job = await check(
      [
        {
          "رقم الصفحة": "12",
          "الأسم للمؤمن": "سامي فؤاد الخطيب 1596ص4+0599111222 واصل كاش",
          "التاريخ للتامين": "46000",
          " المبلغ ": "1,600.00",
          الهاتف: "45500",
          "عمود 7": "45200",
          "عمود 8": "دفتر 2020",
        },
      ],
      importer,
      LEDGER,
    );
    const [r] = await rowsOf(job);
    assert.equal(r.status, "valid", JSON.stringify(r.issues));
    assert.equal(r.parsed.name, "سامي فؤاد الخطيب");
    assert.deepEqual(r.parsed.phones, ["+970599111222"]);
    assert.equal(r.parsed.due, "1600.00");
    assert.equal(r.parsed.paid, "0.00");
    assert.equal(r.parsed.due_on, "2025-12-09");
    assert.ok(messages(r).includes("مش رقم موبايل: انحفظ بالملاحظات"));
    const raw = await one(db, "select raw from public.import_rows where id = $1", [r.id]);
    const notes = await one(db, "select public.import_notes($1, '{}', $2)", [raw, LEDGER]);
    assert.equal(
      notes,
      ["1596ص4+0599111222 واصل كاش", "27/07/2024", "رقم الصفحة: 12", "آخر دفعة: 09/12/2025", "دفعات أقدم: 01/10/2023 · دفتر 2020"].join("\n"),
    );
  });

  test("no phone is a warning, a strange debt date falls back, the same name says where", async () => {
    const job = await check(
      [
        { "الأسم للمؤمن": "كريم ناصر البدوي ص7", "التاريخ للتامين": "2031-05-01" },
        { "الأسم للمؤمن": "كريم ناصر البدوي ص90", "التاريخ للتامين": "13/8/218", " المبلغ ": "300" },
      ],
      importer,
      LEDGER,
    );
    const [a, b] = await rowsOf(job);
    assert.equal(a.status, "valid", JSON.stringify(a.issues));
    assert.deepEqual(a.parsed.phones, []);
    assert.ok(messages(a).includes("ما في رقم موبايل: العميل بينحفظ بدون رقم"));
    assert.ok(messages(a).includes("تاريخ الذمة غريب: بنستعمل تاريخ الرصيد"));
    assert.equal(a.parsed.due_on, undefined);
    assert.equal(b.status, "valid", JSON.stringify(b.issues));
    assert.ok(messages(b).includes(`نفس الاسم بالصف ${a.row_no}: إذا نفس الشخص، ادمجيهم بعد الاستيراد`));
    assert.ok(messages(b).some((m) => m.startsWith("تاريخ الذمة")));
  });

  test("a phone that is meant as one but is wrong: imported without it, the text in the notes (24/11)", async () => {
    const job = await check([{ "الأسم للمؤمن": "هاني جمال", الهاتف: "05991112" }], importer, LEDGER);
    const [r] = await rowsOf(job);
    assert.equal(r.status, "valid");
    assert.ok(messages(r).includes("اتصلّح لحاله: رقم الموبايل ناقص أو غلط"));
    const fixes = await one(db, "select fixes from public.import_rows where id = $1", [r.id]);
    assert.equal(fixes.phone, "");
    assert.match(fixes.notes, /الهاتف من Excel \(ما انقرأ\): 05991112/);
  });

  test("a person's correction of the name is kept as written", async () => {
    const job = await check([{ "الأسم للمؤمن": "عماد سعيد 12ص3" }], importer, { "الأسم للمؤمن": "name", المبلغ: "premium", الهاتف: "phone", "رقم الصفحة": "notes" });
    const [r] = await rowsOf(job);
    const res = await as(db, importer, (tx) => one(tx, "select public.import_fix_row($1, $2)", [r.id, { name: "عماد سعيد يوسف" }]));
    assert.equal(res.parsed.name, "عماد سعيد يوسف");
  });
});

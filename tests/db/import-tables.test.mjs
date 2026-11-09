// 1.11: the Excel import's tables (D-31). Only the import permission sees or writes them; rows
// arrive only while the job is uploading and stay as read; status, parsed and issues belong to
// the database; nothing is deleted; a closed job doesn't change; a person's decision is logged.

import assert from "node:assert/strict";
import { before, describe, test } from "node:test";

import { addStaff, as, asService, freshDb, one } from "./harness.mjs";

let db, owner, office, importer, followup;

const sha = "a".repeat(64);

const newJob = (who, fields = {}) =>
  as(db, who, (tx) =>
    one(
      tx,
      `insert into public.import_jobs (file_name, file_sha256, file_size, sheet, totals)
       values ($1, $2, $3, $4, $5) returning id`,
      [fields.file_name ?? "زبائن.xlsx", fields.sha ?? sha, fields.size ?? 2048, "Sheet1", { rows: 2 }],
    ),
  );

const addRow = (who, jobId, rowNo, raw = { "اسم الزبون": "زبون تجريبي" }) =>
  as(db, who, (tx) =>
    one(tx, "insert into public.import_rows (job_id, row_no, raw) values ($1, $2, $3) returning id", [jobId, rowNo, raw]),
  );

const setStatus = (jobId, status) =>
  asService(db, (tx) => tx.query("update public.import_jobs set status = $2 where id = $1", [jobId, status]));

before(async () => {
  db = await freshDb();
  owner = await addStaff(db, { role: "owner", mfa: false });
  office = await addStaff(db, { role: "office" });
  importer = await addStaff(db, { role: "office", extra: ["import"] });
  followup = await addStaff(db, { role: "followup", extra: ["import"] });
});

describe("who", () => {
  test("the import permission starts a job and sends rows; who started it is stamped", async () => {
    const job = await newJob(importer);
    await addRow(importer, job, 2);
    assert.equal(await one(db, "select created_by from public.import_jobs where id = $1", [job]), importer.staffId);
    assert.equal(await one(db, "select status from public.import_jobs where id = $1", [job]), "uploading");
    assert.equal(await one(db, "select status from public.import_rows where job_id = $1", [job]), "pending");
  });

  test("without it: nothing seen, nothing written", async () => {
    const job = await newJob(owner);
    await addRow(owner, job, 2);
    await assert.rejects(newJob(office), /row-level security/);
    const seen = await as(db, office, (tx) => one(tx, "select count(*)::int from public.import_jobs"));
    assert.equal(seen, 0);
    const rows = await as(db, office, (tx) => one(tx, "select count(*)::int from public.import_rows"));
    assert.equal(rows, 0);
    await assert.rejects(addRow(office, job, 3), /row-level security/);
  });

  test("followup never imports, even given the permission", async () => {
    await assert.rejects(newJob(followup), /row-level security/);
  });

  test("anon gets nothing at all", async () => {
    await assert.rejects(as(db, "anon", (tx) => tx.query("select * from public.import_rows")), /permission denied/);
  });
});

describe("what a request may set (D-36)", () => {
  test("a job can't start as done or with a result", async () => {
    await assert.rejects(
      as(db, owner, (tx) =>
        tx.query(
          "insert into public.import_jobs (file_name, file_sha256, file_size, status) values ('x.xlsx', $1, 10, 'done')",
          [sha],
        ),
      ),
      /permission denied/,
    );
  });

  test("staff can't set a row's status, parsed or issues", async () => {
    const job = await newJob(owner);
    const row = await addRow(owner, job, 2);
    await assert.rejects(
      as(db, owner, (tx) => tx.query("update public.import_rows set status = 'valid' where id = $1", [row])),
      /permission denied/,
    );
    await assert.rejects(
      as(db, owner, (tx) => tx.query("update public.import_rows set parsed = '{}' where id = $1", [row])),
      /permission denied/,
    );
  });

  test("the original file's path is the job's own, set once", async () => {
    const job = await newJob(owner);
    await assert.rejects(
      as(db, owner, (tx) =>
        tx.query("update public.import_jobs set storage_path = $2 where id = $1", [
          job,
          "00000000-0000-0000-0000-000000000000/11111111-1111-1111-1111-111111111111.xlsx",
        ]),
      ),
      /import_jobs_path_is_its_own/,
    );
    const path = `${job}/11111111-1111-1111-1111-111111111111.xlsx`;
    await as(db, owner, (tx) => tx.query("update public.import_jobs set storage_path = $2 where id = $1", [job, path]));
    await assert.rejects(
      as(db, owner, (tx) =>
        tx.query("update public.import_jobs set storage_path = $2 where id = $1", [
          job,
          `${job}/22222222-2222-2222-2222-222222222222.xlsx`,
        ]),
      ),
      /stays where it was/,
    );
  });

  test("a bad fingerprint or an empty file is refused", async () => {
    await assert.rejects(newJob(owner, { sha: "abc" }), /check constraint/);
    await assert.rejects(newJob(owner, { size: 0 }), /check constraint/);
  });
});

describe("rows", () => {
  test("one row number once per job", async () => {
    const job = await newJob(owner);
    await addRow(owner, job, 2);
    await assert.rejects(addRow(owner, job, 2), /import_rows_job_row_key/);
  });

  test("raw stays as read from Excel, even for the secret key", async () => {
    const job = await newJob(owner);
    const row = await addRow(owner, job, 2);
    await assert.rejects(
      asService(db, (tx) => tx.query(`update public.import_rows set raw = '{"x":1}' where id = $1`, [row])),
      /stays as read/,
    );
  });

  test("rows arrive only while the job is uploading", async () => {
    const job = await newJob(owner);
    await addRow(owner, job, 2);
    await setStatus(job, "validating");
    await assert.rejects(addRow(owner, job, 3), /only while the import is uploading/);
    await assert.rejects(
      as(db, owner, (tx) => tx.query("update public.import_jobs set mapping = '{\"a\":\"b\"}' where id = $1", [job])),
      /set while uploading/,
    );
  });

  test("a person's decision is logged; the database's own checks aren't", async () => {
    const job = await newJob(owner);
    const row = await addRow(owner, job, 2);
    await asService(db, (tx) =>
      tx.query(`update public.import_rows set status = 'duplicate', parsed = '{"name":"x"}' where id = $1`, [row]),
    );
    const before = await one(db, "select count(*)::int from public.audit_log where table_name = 'import_rows' and record_id = $1", [row]);
    assert.equal(before, 0);
    // Staff decide through import_resolve_row (8.4), which logs them by name; here the table's own trigger.
    await asService(db, (tx) => tx.query("update public.import_rows set resolution = 'new' where id = $1", [row]));
    const { rows } = await db.query(
      "select action, new_data from public.audit_log where table_name = 'import_rows' and record_id = $1",
      [row],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].new_data.resolution, "new");
    assert.equal(rows[0].new_data.raw, "[hidden]");
  });

  test("a resolution is new, skip or merge with an id", async () => {
    const job = await newJob(owner);
    const row = await addRow(owner, job, 2);
    await assert.rejects(
      asService(db, (tx) => tx.query("update public.import_rows set resolution = 'replace' where id = $1", [row])),
      /check constraint/,
    );
    await asService(db, (tx) =>
      tx.query("update public.import_rows set resolution = $2 where id = $1", [row, `merge:${owner.staffId}`]),
    );
  });
});

describe("closed jobs and nothing deleted (D-16)", () => {
  test("a done job and its rows don't change", async () => {
    const job = await newJob(owner);
    const row = await addRow(owner, job, 2);
    await asService(db, (tx) =>
      tx.query("update public.import_jobs set status = 'done', committed_at = now(), committed_by = $2 where id = $1", [
        job,
        owner.staffId,
      ]),
    );
    await assert.rejects(
      as(db, owner, (tx) =>
        tx.query("update public.import_jobs set archived_at = now(), archive_reason = 'غلط' where id = $1", [job]),
      ),
      /closed/,
    );
    await assert.rejects(
      asService(db, (tx) => tx.query("update public.import_rows set resolution = 'skip' where id = $1", [row])),
      /closed/,
    );
  });

  test("done needs who and when", async () => {
    const job = await newJob(owner);
    await assert.rejects(setStatus(job, "done"), /import_jobs_commit_stamped/);
  });

  test("a job is given up with a reason, and then is closed", async () => {
    const job = await newJob(owner);
    await assert.rejects(
      as(db, owner, (tx) => tx.query("update public.import_jobs set archived_at = now() where id = $1", [job])),
      /archive_needs_reason/,
    );
    await as(db, owner, (tx) =>
      tx.query("update public.import_jobs set archived_at = now(), archive_reason = 'الملف الغلط' where id = $1", [job]),
    );
    await assert.rejects(addRow(owner, job, 2), /only while the import is uploading/);
  });

  test("no delete, not even with the secret key", async () => {
    const job = await newJob(owner);
    const row = await addRow(owner, job, 2);
    await assert.rejects(asService(db, (tx) => tx.query("delete from public.import_rows where id = $1", [row])), /denied|not allowed/);
    await assert.rejects(db.query("delete from public.import_rows where id = $1", [row]), /not allowed/);
    await assert.rejects(db.query("delete from public.import_jobs where id = $1", [job]), /not allowed/);
  });
});

describe("column_mappings", () => {
  test("one live mapping per set of columns, and changes are logged", async () => {
    const id = await as(db, importer, (tx) =>
      one(tx, "insert into public.column_mappings (name, fingerprint, mapping) values ($1, $2, $3) returning id", [
        "ملف الزبائن",
        "اسم الزبون|جوال|ينتهي",
        { "اسم الزبون": "customer.full_name" },
      ]),
    );
    await assert.rejects(
      as(db, importer, (tx) =>
        tx.query("insert into public.column_mappings (name, fingerprint, mapping) values ('ثاني', 'اسم الزبون|جوال|ينتهي', '{}')"),
      ),
      /column_mappings_fingerprint_key/,
    );
    const logged = await one(db, "select count(*)::int from public.audit_log where table_name = 'column_mappings' and record_id = $1", [id]);
    assert.equal(logged, 1);
    const seen = await as(db, office, (tx) => one(tx, "select count(*)::int from public.column_mappings"));
    assert.equal(seen, 0);
  });
});

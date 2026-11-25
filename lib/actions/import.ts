"use server";

import { revalidatePath } from "next/cache";

import type { ActionErrorCode, ActionResult } from "@/lib/actions/types";
import { IMPORT_BATCH, IMPORT_FIELDS, IMPORT_MAX_BYTES, type ImportMapping } from "@/lib/import";
import { requirePermission } from "@/lib/queries/session";
import type { ImportIssue, ImportResult, ImportRowStatus } from "@/lib/queries/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// The Excel import (A, 8.2–8.6, D-31): writing. The browser reads the file (SheetJS) and sends
// its rows; the database checks, decides and commits (import_validate, import_commit_*). These
// actions only pass things through and turn the database's answers into Arabic.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const BUCKET = "imports";
const FIELDS = new Set<string>([...IMPORT_FIELDS, "ignore"]);

type Fail = { ok: false; error: { code: ActionErrorCode; message: string; field?: string } };
const fail = (code: ActionErrorCode, message: string, field?: string): Fail => ({ ok: false, error: { code, message, field } });

/** The database's error (message = code, details in English) → Arabic for the screen. */
function fromDb(error: { message: string; details?: string | null; code?: string }): Fail {
  const d = error.details ?? "";
  if (error.message === "forbidden" || error.code === "42501") {
    return fail("forbidden", d.includes("manager") ? "الاعتماد للمدير بس." : "ما عندك صلاحية الاستيراد.");
  }
  if (error.message === "not_found") return fail("not_found", "ما لقينا الاستيراد أو الصف.");
  let m: RegExpMatchArray | null;
  if ((m = d.match(/rows arrived: (\d+) of (\S+)/))) return fail("invalid_input", `ما وصلت كل الصفوف (${m[1]} من ${m[2]}). ارفعي الملف من جديد.`);
  if (d.includes("name column")) return fail("invalid_input", "لازم تختاري عمود الاسم.", "mapping");
  if (d.includes("two columns")) return fail("invalid_input", "في حقل مختار لعمودين. كل حقل لعمود واحد.", "mapping");
  if (d.includes("unknown fields")) return fail("invalid_input", "في حقل مش معروف بالمطابقة.", "mapping");
  if ((m = d.match(/(\d+) rows still need a decision/))) return fail("invalid_input", `في ${m[1]} صف لسا بدهم قرار قبل الاعتماد.`);
  if (d.includes("balance date")) return fail("invalid_input", "اكتبي تاريخ آخر تحديث للملف، قبل اليوم.", "balanceDate");
  if (d.includes("nothing to import")) return fail("invalid_input", "ما في صفوف للاستيراد.");
  if (d.includes("in review")) return fail("invalid_input", "الاستيراد مش بمرحلة المراجعة.");
  if (d.includes("new or merge")) return fail("invalid_input", "الدمج أو الجديد للصفوف المكررة بس.");
  if (d.includes("the import is") || d.includes("isn't being committed")) return fail("stale", "حالة الاستيراد تغيّرت. حدّثي الصفحة.");
  return fail("unknown", "ما زبط. جرّبي كمان مرة.");
}

function extOf(name: string): "xlsx" | "xls" | "csv" | null {
  const ext = name.toLowerCase().split(".").pop();
  return ext === "xlsx" || ext === "xls" || ext === "csv" ? ext : null;
}

function cleanMapping(mapping: ImportMapping): Record<string, string> | null {
  const out: Record<string, string> = {};
  const entries = Object.entries(mapping);
  if (entries.length === 0 || entries.length > 200) return null;
  for (const [column, field] of entries) {
    if (typeof column !== "string" || column.length > 200 || !FIELDS.has(field)) return null;
    out[column] = field;
  }
  return out;
}

export type NewImportInput = {
  fileName: string;
  sha256: string;
  size: number;
  sheet: string;
  mapping: ImportMapping;
  rows: number;
  balanceDate?: string | null;
  /** The same file was imported before, and the person still wants it. */
  allowRepeat?: boolean;
};

/**
 * Starts an import: the job (as the person, RLS), and a one-time link for the browser to put
 * the original file straight into the private bucket (it never passes through our server).
 */
export async function createImportJob(
  input: NewImportInput,
): Promise<ActionResult<{ jobId: string; path: string; token: string }>> {
  await requirePermission("import");
  const ext = extOf(input.fileName ?? "");
  if (!ext) return fail("invalid_input", "بنقبل ملفات Excel بس (xlsx أو xls أو csv).", "file");
  if (!/^[0-9a-f]{64}$/.test(input.sha256 ?? "")) return fail("invalid_input", "ما قدرنا نقرأ الملف.", "file");
  if (!Number.isInteger(input.size) || input.size < 1 || input.size > IMPORT_MAX_BYTES) return fail("invalid_input", "الملف أكبر من 50 ميجا.", "file");
  if (!Number.isInteger(input.rows) || input.rows < 1 || input.rows > 200_000) return fail("invalid_input", "الورقة فاضية أو كبيرة كثير.", "sheet");
  if (input.balanceDate && !DATE.test(input.balanceDate)) return fail("invalid_input", "التاريخ مش مفهوم.", "balanceDate");
  const mapping = cleanMapping(input.mapping);
  if (!mapping) return fail("invalid_input", "المطابقة مش كاملة.", "mapping");
  if (!Object.values(mapping).includes("name")) return fail("invalid_input", "لازم تختاري عمود الاسم.", "mapping");

  const supabase = await createClient();
  if (!input.allowRepeat) {
    const { data: same } = await supabase
      .from("import_jobs")
      .select("id, status, created_at")
      .eq("file_sha256", input.sha256)
      .is("archived_at", null)
      .limit(1);
    if (same && same.length) return fail("invalid_input", "هالملف نفسه انرفع قبل هيك. متأكدة بدك ترفعيه كمان مرة؟", "repeat");
  }

  const { data: job, error } = await supabase
    .from("import_jobs")
    .insert({
      file_name: input.fileName.trim().slice(0, 200),
      file_sha256: input.sha256,
      file_size: input.size,
      sheet: input.sheet.trim().slice(0, 100) || null,
      mapping,
      totals: { rows: input.rows },
      balance_date: input.balanceDate || null,
    })
    .select("id")
    .single();
  if (error) return fromDb(error);

  const path = `${job.id}/${crypto.randomUUID()}.${ext}`;
  const { data: link, error: linkError } = await createAdminClient().storage.from(BUCKET).createSignedUploadUrl(path);
  if (linkError || !link) return fail("unknown", "ما قدرنا نجهّز رفع الملف. جرّبي كمان مرة.");
  revalidatePath("/import");
  return { ok: true, data: { jobId: job.id, path, token: link.token } };
}

/** After the browser uploaded the original: check it's there and the right size, then keep its path. */
export async function confirmImportFile(jobId: string, path: string): Promise<ActionResult<null>> {
  await requirePermission("import");
  if (!UUID.test(jobId) || !path.startsWith(`${jobId}/`)) return fail("invalid_input", "الملف مش تابع لهالاستيراد.");
  const supabase = await createClient();
  const { data: job } = await supabase.from("import_jobs").select("file_size").eq("id", jobId).maybeSingle();
  if (!job) return fail("not_found", "ما لقينا الاستيراد.");
  const name = path.slice(jobId.length + 1);
  const { data: files } = await createAdminClient().storage.from(BUCKET).list(jobId, { search: name });
  const file = files?.find((f) => f.name === name);
  const size = Number((file?.metadata as { size?: number } | undefined)?.size ?? -1);
  if (!file || size !== job.file_size) return fail("invalid_input", "الملف ما وصل كامل. ارفعيه من جديد.", "file");
  const { error } = await supabase.from("import_jobs").update({ storage_path: path }).eq("id", jobId);
  if (error) return fromDb(error);
  return { ok: true, data: null };
}

export type ImportRowInput = { rowNo: number; raw: Record<string, string> };

/** Up to 500 rows as read, while the import is uploading. Sending a batch twice is harmless. */
export async function pushImportRows(jobId: string, rows: ImportRowInput[]): Promise<ActionResult<{ count: number }>> {
  await requirePermission("import");
  if (!UUID.test(jobId)) return fail("not_found", "ما لقينا الاستيراد.");
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > IMPORT_BATCH) return fail("invalid_input", "دفعة الصفوف مش صحيحة.");
  for (const r of rows) {
    if (!Number.isInteger(r.rowNo) || r.rowNo < 1 || typeof r.raw !== "object" || r.raw === null) return fail("invalid_input", "صف مش مفهوم.");
    const entries = Object.entries(r.raw);
    if (entries.length > 200 || entries.some(([k, v]) => typeof v !== "string" || v.length > 2000 || k.length > 200)) {
      return fail("invalid_input", `الصف ${r.rowNo} فيه خلايا طويلة كثير.`);
    }
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("import_rows")
    .upsert(
      rows.map((r) => ({ job_id: jobId, row_no: r.rowNo, raw: r.raw })),
      { onConflict: "job_id,row_no", ignoreDuplicates: true },
    );
  if (error) {
    if (error.message.includes("only while the import is uploading")) return fail("stale", "الاستيراد تجاوز مرحلة الرفع.");
    return fromDb(error);
  }
  return { ok: true, data: { count: rows.length } };
}

/** A saved mapping for a file with exactly these columns. */
export async function lookupColumnMapping(fingerprint: string): Promise<ActionResult<{ name: string; mapping: ImportMapping } | null>> {
  await requirePermission("import");
  const supabase = await createClient();
  const { data } = await supabase
    .from("column_mappings")
    .select("name, mapping")
    .eq("fingerprint", String(fingerprint).slice(0, 4000))
    .is("archived_at", null)
    .maybeSingle();
  return { ok: true, data: data ? { name: data.name, mapping: data.mapping as ImportMapping } : null };
}

/** Keeps a mapping for files with the same columns (a new one, or this one's update). */
export async function saveColumnMapping(name: string, fingerprint: string, mapping: ImportMapping): Promise<ActionResult<null>> {
  await requirePermission("import");
  const clean = cleanMapping(mapping);
  const label = String(name ?? "").trim().slice(0, 100);
  if (!clean || label.length < 2 || !fingerprint) return fail("invalid_input", "المطابقة مش كاملة.");
  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("column_mappings")
    .select("id")
    .eq("fingerprint", fingerprint.slice(0, 4000))
    .is("archived_at", null)
    .maybeSingle();
  const { error } = existing
    ? await supabase.from("column_mappings").update({ name: label, mapping: clean }).eq("id", existing.id)
    : await supabase.from("column_mappings").insert({ name: label, fingerprint: fingerprint.slice(0, 4000), mapping: clean });
  if (error) return fromDb(error);
  return { ok: true, data: null };
}

/** Checks the next rows (the database does it, 500 at a time). Call again until done. */
export async function validateImport(
  jobId: string,
  after = 0,
): Promise<ActionResult<{ done: boolean; lastRow: number; counts?: Partial<Record<ImportRowStatus, number>> }>> {
  await requirePermission("import");
  if (!UUID.test(jobId)) return fail("not_found", "ما لقينا الاستيراد.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_validate", { p_job: jobId, p_after: Math.max(0, Math.floor(after)), p_limit: IMPORT_BATCH });
  if (error) return fromDb(error);
  const res = data as { done: boolean; last_row: number; counts?: Partial<Record<ImportRowStatus, number>> };
  if (res.done) revalidatePath(`/import/${jobId}`);
  return { ok: true, data: { done: res.done, lastRow: res.last_row, counts: res.counts } };
}

/** A correction by field; null takes it back to the Excel cell. The row is checked again. */
export async function fixImportRow(
  rowId: string,
  fixes: Record<string, string | null>,
): Promise<ActionResult<{ status: ImportRowStatus; issues: ImportIssue[] }>> {
  await requirePermission("import");
  if (!UUID.test(rowId)) return fail("not_found", "ما لقينا الصف.");
  const clean: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(fixes ?? {})) {
    if (!(IMPORT_FIELDS as readonly string[]).includes(k)) return fail("invalid_input", "حقل مش معروف.");
    clean[k] = v === null ? null : String(v).slice(0, 2000);
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_fix_row", { p_row: rowId, p_fixes: clean });
  if (error) return fromDb(error);
  const res = data as { status: ImportRowStatus; issues: ImportIssue[] };
  revalidatePath("/import/[id]", "page");
  return { ok: true, data: { status: res.status, issues: res.issues } };
}

/** A person's decision on a row: skip, new, merge:<customer>, or null to take it back. */
export async function resolveImportRow(rowId: string, resolution: string | null): Promise<ActionResult<null>> {
  await requirePermission("import");
  if (!UUID.test(rowId)) return fail("not_found", "ما لقينا الصف.");
  if (resolution !== null && !/^(new|skip|pay|merge:[0-9a-f-]{36})$/.test(resolution)) return fail("invalid_input", "القرار مش مفهوم.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("import_resolve_row", { p_row: rowId, p_resolution: resolution as string });
  if (error) return fromDb(error);
  revalidatePath("/import/[id]", "page");
  return { ok: true, data: null };
}

/** "The file was last updated on": the date of lump-sum payments with no policy date. */
export async function setImportBalanceDate(jobId: string, date: string): Promise<ActionResult<null>> {
  await requirePermission("import");
  if (!UUID.test(jobId)) return fail("not_found", "ما لقينا الاستيراد.");
  if (!DATE.test(date)) return fail("invalid_input", "التاريخ مش مفهوم.", "balanceDate");
  const supabase = await createClient();
  const { error } = await supabase.from("import_jobs").update({ balance_date: date }).eq("id", jobId);
  if (error) return fromDb(error);
  revalidatePath(`/import/${jobId}`);
  return { ok: true, data: null };
}

/** The manager starts the commit: every row decided, a balance date when there's money. */
export async function startImportCommit(jobId: string): Promise<ActionResult<{ rows: number }>> {
  await requirePermission("import");
  if (!UUID.test(jobId)) return fail("not_found", "ما لقينا الاستيراد.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_commit_start", { p_job: jobId });
  if (error) return fromDb(error);
  return { ok: true, data: { rows: (data as { rows: number }).rows } };
}

/** The next 500 rows, each all or nothing. Call again until done. */
export async function commitImportRows(jobId: string, after = 0): Promise<ActionResult<{ done: boolean; lastRow: number }>> {
  await requirePermission("import");
  if (!UUID.test(jobId)) return fail("not_found", "ما لقينا الاستيراد.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_commit_rows", { p_job: jobId, p_after: Math.max(0, Math.floor(after)), p_limit: IMPORT_BATCH });
  if (error) return fromDb(error);
  const res = data as { done: boolean; last_row: number };
  return { ok: true, data: { done: res.done, lastRow: res.last_row } };
}

/** The reconciliation: done only when every count and sum agrees. */
export async function finishImportCommit(jobId: string): Promise<ActionResult<ImportResult>> {
  await requirePermission("import");
  if (!UUID.test(jobId)) return fail("not_found", "ما لقينا الاستيراد.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_commit_finish", { p_job: jobId });
  if (error) return fromDb(error);
  revalidatePath("/import");
  revalidatePath(`/import/${jobId}`);
  revalidatePath("/", "layout");
  return { ok: true, data: data as ImportResult };
}

/** Gives up an import before its commit (archived with the reason, D-16; the file stays). */
export async function abandonImport(jobId: string, reason: string): Promise<ActionResult<null>> {
  await requirePermission("import");
  if (!UUID.test(jobId)) return fail("not_found", "ما لقينا الاستيراد.");
  const why = String(reason ?? "").trim();
  if (why.length < 3) return fail("invalid_input", "السبب لازم ينكتب.", "reason");
  const supabase = await createClient();
  const { error } = await supabase
    .from("import_jobs")
    .update({ archived_at: new Date().toISOString(), archive_reason: why.slice(0, 500) })
    .eq("id", jobId);
  if (error) return error.message.includes("committed") ? fail("invalid_input", "الاستيراد المعتمد ما بينلغى.") : fromDb(error);
  revalidatePath("/import");
  revalidatePath(`/import/${jobId}`);
  return { ok: true, data: null };
}

/** The sentence the person types to wipe; the database checks it too. */
const WIPE_SENTENCE = "امسح كل البيانات";

/**
 * «مسح كل البيانات والبدء من جديد» (23/11): the database clears the office's data, keeps a copy
 * in wipe_backup and writes the audit line (wipe_office_data). Then a fresh import.
 */
export async function wipeOfficeData(sentence: string): Promise<ActionResult<null>> {
  await requirePermission("import");
  if (sentence.trim() !== WIPE_SENTENCE) return fail("invalid_input", `اكتبي «${WIPE_SENTENCE}» بالزبط.`, "sentence");
  const supabase = await createClient();
  const { error } = await supabase.rpc("wipe_office_data", { p_confirm: sentence.trim() });
  if (error) {
    if (error.message === "forbidden") return fail("forbidden", "ما عندك صلاحية المسح.");
    if (error.message === "invalid_input") return fail("invalid_input", `اكتبي «${WIPE_SENTENCE}» بالزبط.`, "sentence");
    return fromDb(error);
  }
  revalidatePath("/", "layout");
  return { ok: true, data: null };
}

/**
 * Decides every row still waiting the way the file says (25/11): a known name updates that
 * customer, a drop is a payment, the unreadable rest is left out (kept under «مستبعدة»).
 */
export async function autoDecideImport(jobId: string): Promise<ActionResult<{ merged: number; paid: number; skipped: number }>> {
  await requirePermission("import");
  if (!UUID.test(jobId)) return fail("not_found", "ما لقينا الاستيراد.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_auto_decide", { p_job: jobId });
  if (error) return fromDb(error);
  return { ok: true, data: data as { merged: number; paid: number; skipped: number } };
}

/** Leaves out every row of the import that still waits for a decision (24/11). Returns how many. */
export async function skipWaitingRows(jobId: string): Promise<ActionResult<{ count: number }>> {
  await requirePermission("import");
  if (!UUID.test(jobId)) return fail("not_found", "ما لقينا الاستيراد.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_skip_waiting", { p_job: jobId });
  if (error) return fromDb(error);
  revalidatePath(`/import/${jobId}`);
  return { ok: true, data: { count: Number(data) || 0 } };
}

/**
 * For the search box when it finds nobody: is the name in a file that waits for approval?
 * Then the person is told the file isn't in the system yet (24/11). Only for whoever may import
 * (RLS on import_rows); anyone else gets null.
 */
export async function findInWaitingImport(q: string): Promise<{ jobId: string; count: number } | null> {
  const text = String(q ?? "").trim().slice(0, 100);
  if (text.length < 2) return null;
  const supabase = await createClient();
  const { data: jobs } = await supabase
    .from("import_jobs")
    .select("id")
    .in("status", ["review", "validating", "committing"])
    .is("archived_at", null)
    .order("created_at", { ascending: false })
    .limit(1);
  const jobId = jobs?.[0]?.id;
  if (!jobId) return null;
  const like = `%${text.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
  const { count } = await supabase
    .from("import_rows")
    .select("id", { count: "exact", head: true })
    .eq("job_id", jobId)
    .ilike("parsed->>name", like);
  return { jobId, count: count ?? 0 };
}

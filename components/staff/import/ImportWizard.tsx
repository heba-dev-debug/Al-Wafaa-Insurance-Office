"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, LoaderCircle, Upload } from "lucide-react";
import type { WorkBook } from "xlsx";
import { Button } from "@/components/Button";
import { Card, CardHeader } from "@/components/Card";
import { CheckboxField, DateField, SelectField, TextField } from "@/components/Field";
import { Note } from "@/components/Note";
import { Steps } from "@/components/Steps";
import { ColumnMapper } from "@/components/staff/import/ColumnMapper";
import { readSheet, readWorkbook, sha256Hex, type SheetData } from "@/components/staff/import/readWorkbook";
import {
  autoDecideImport,
  commitImportRows,
  confirmImportFile,
  createImportJob,
  finishImportCommit,
  lookupColumnMapping,
  pushImportRows,
  saveColumnMapping,
  startImportCommit,
  validateImport,
} from "@/lib/actions/import";
import { formatCount } from "@/lib/format";
import {
  FIELD_LABEL,
  IMPORT_BATCH,
  IMPORT_MAX_BYTES,
  MONEY_FIELDS,
  headerFingerprint,
  suggestMapping,
  type ImportField,
  type ImportMapping,
} from "@/lib/import";
import { createClient } from "@/lib/supabase/client";

// «استيراد من Excel» (8.2, 8.3): pick the file, the sheet, match the columns, look at the first
// rows, then send: the original to the private bucket, the rows 500 at a time, and the database
// checks them. Then (25/11, the file is the source) the manager's upload decides every row the
// way the file says and commits on its own; anyone else lands on the review (8.5, 8.6).

const STEPS = ["رفع الملف", "مطابقة الأعمدة", "التحقق والمعاينة", "الاعتماد"];
const CONTENT_TYPE: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
};

type Progress = { label: string; done: number; total: number };

export function ImportWizard({ yesterday, isOwner }: { yesterday: string; isOwner: boolean }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef(false);

  const [file, setFile] = useState<File | null>(null);
  const [sha, setSha] = useState("");
  const [book, setBook] = useState<WorkBook | null>(null);
  const [sheet, setSheet] = useState("");
  const [data, setData] = useState<SheetData | null>(null);
  const [mapping, setMapping] = useState<ImportMapping>({});
  const [savedName, setSavedName] = useState<string | null>(null);
  const [keepMapping, setKeepMapping] = useState(true);
  const [mappingName, setMappingName] = useState("");
  const [balanceDate, setBalanceDate] = useState(yesterday);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [askRepeat, setAskRepeat] = useState(false);

  const step = progress ? 2 : data ? 1 : 0;
  const mapped = Object.values(mapping);
  const hasMoney = MONEY_FIELDS.some((f) => mapped.includes(f));

  async function pickFile(f: File | undefined) {
    if (!f) return;
    setError(null);
    setAskRepeat(false);
    if (!/\.(xlsx|xls|csv)$/i.test(f.name)) return setError({ message: "بنقبل ملفات Excel بس (xlsx أو xls أو csv)." });
    if (f.size > IMPORT_MAX_BYTES) return setError({ message: "الملف أكبر من 50 ميجا." });
    setReading(true);
    try {
      const buffer = await f.arrayBuffer();
      const [hash, wb] = await Promise.all([sha256Hex(buffer), readWorkbook(buffer, f.name)]);
      setFile(f);
      setSha(hash);
      setBook(wb);
      setMappingName(f.name.replace(/\.[^.]+$/, ""));
      const first = wb.SheetNames.find((n) => wb.Sheets[n]?.["!ref"]) ?? wb.SheetNames[0];
      await chooseSheet(wb, first);
    } catch {
      setError({ message: "ما قدرنا نقرأ الملف. تأكدي إنه ملف Excel سليم ومش محمي بكلمة سر." });
    } finally {
      setReading(false);
    }
  }

  async function chooseSheet(wb: WorkBook, name: string) {
    setSheet(name);
    const d = await readSheet(wb, name);
    setData(d);
    const saved = d.headers.length ? await lookupColumnMapping(headerFingerprint(d.headers)) : null;
    if (saved?.ok && saved.data) {
      setMapping({ ...suggestMapping(d.headers), ...saved.data.mapping });
      setSavedName(saved.data.name);
    } else {
      setMapping(suggestMapping(d.headers));
      setSavedName(null);
    }
  }

  function reset() {
    setFile(null);
    setBook(null);
    setData(null);
    setMapping({});
    setSavedName(null);
    setError(null);
    setAskRepeat(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function send(allowRepeat = false) {
    if (!file || !data) return;
    setError(null);
    setAskRepeat(false);
    stopRef.current = false;
    const ext = file.name.toLowerCase().split(".").pop() ?? "xlsx";

    setProgress({ label: "عم نجهّز الاستيراد…", done: 0, total: data.rows.length });
    const created = await createImportJob({
      fileName: file.name,
      sha256: sha,
      size: file.size,
      sheet,
      mapping,
      rows: data.rows.length,
      balanceDate: hasMoney ? balanceDate : null,
      allowRepeat,
    });
    if (!created.ok) {
      setProgress(null);
      setError({ message: created.error.message, field: created.error.field });
      if (created.error.field === "repeat") setAskRepeat(true);
      return;
    }
    const { jobId, path, token } = created.data;
    const fail = (message: string) => {
      setProgress(null);
      setError({ message: `${message} الاستيراد انحفظ بالقائمة، وبتقدري تلغيه من هناك.` });
    };

    // 1. The original, straight to the private bucket.
    setProgress({ label: "عم نرفع الملف الأصلي…", done: 0, total: data.rows.length });
    const { error: upErr } = await createClient()
      .storage.from("imports")
      .uploadToSignedUrl(path, token, file, { contentType: CONTENT_TYPE[ext] ?? file.type, upsert: false });
    if (upErr) return fail("ما ارتفع الملف الأصلي.");
    const confirmed = await confirmImportFile(jobId, path);
    if (!confirmed.ok) return fail(confirmed.error.message);

    if (keepMapping && mappingName.trim().length >= 2) {
      await saveColumnMapping(mappingName, headerFingerprint(data.headers), mapping);
    }

    // 2. The rows, 500 at a time.
    for (let i = 0; i < data.rows.length; i += IMPORT_BATCH) {
      if (stopRef.current) return fail("وقّفتي الإرسال.");
      setProgress({ label: "عم نبعت الصفوف…", done: i, total: data.rows.length });
      const res = await pushImportRows(jobId, data.rows.slice(i, i + IMPORT_BATCH));
      if (!res.ok) return fail(res.error.message);
    }

    // 3. The database checks them, 500 at a time.
    let after = 0;
    for (;;) {
      if (stopRef.current) return fail("وقّفتي الفحص.");
      setProgress({ label: "عم نفحص الصفوف…", done: after ? data.rows.findIndex((r) => r.rowNo > after) : 0, total: data.rows.length });
      const res = await validateImport(jobId, after);
      if (!res.ok) return fail(res.error.message);
      if (res.data.done) break;
      after = res.data.lastRow;
    }

    // 4. The file is the source (25/11): every row decided the way it says, and in it goes.
    //    Only the manager commits (the database checks); anyone else lands on the review.
    if (isOwner) {
      setProgress({ label: "عم نقرّر الصفوف حسب الملف…", done: data.rows.length, total: data.rows.length });
      const decided = await autoDecideImport(jobId);
      if (!decided.ok) return fail(decided.error.message);
      const start = await startImportCommit(jobId);
      if (!start.ok) return fail(start.error.message);
      let last = 0;
      for (;;) {
        setProgress({ label: "عم نستورد…", done: last ? data.rows.findIndex((r) => r.rowNo > last) : 0, total: data.rows.length });
        const res = await commitImportRows(jobId, last);
        if (!res.ok) return fail(`${res.error.message} اللي انستورد بضل، وبتكمّلي من صفحة الاستيراد.`);
        if (res.data.done) break;
        last = res.data.lastRow;
      }
      setProgress({ label: "عم نطابق العدد والمبالغ…", done: data.rows.length, total: data.rows.length });
      await finishImportCommit(jobId);
    }
    router.push(`/import/${jobId}`);
  }

  const fieldsShown = (Object.entries(mapping).filter(([, f]) => f !== "ignore") as [string, ImportField][]).slice(0, 8);
  const samples: Record<string, string[]> = {};
  if (data) {
    for (const h of data.headers) {
      samples[h] = data.rows
        .map((r) => r.raw[h])
        .filter(Boolean)
        .slice(0, 3);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Steps steps={STEPS} current={step} />

      {step === 0 && (
        <Card>
          <div
            className="flex flex-col items-center gap-3 rounded-card border-2 border-dashed border-field-border px-6 py-10 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              pickFile(e.dataTransfer.files[0]);
            }}
          >
            {reading ? (
              <LoaderCircle className="size-8 animate-spin text-muted" aria-hidden="true" />
            ) : (
              <FileSpreadsheet className="size-8 text-muted" aria-hidden="true" />
            )}
            <p className="font-medium">{reading ? "عم نقرأ الملف…" : "اسحبي ملف Excel لهون، أو اختاريه"}</p>
            <p className="text-sm text-muted">xlsx أو xls أو csv، لحد 50 ميجا. الملف بينقرأ على جهازك.</p>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="sr-only"
              id="import-file"
              onChange={(e) => pickFile(e.target.files?.[0])}
            />
            <label htmlFor="import-file">
              <span className="inline-flex min-h-control cursor-pointer items-center gap-2 rounded-control border border-brand bg-brand px-[18px] text-on-brand">
                <Upload className="size-4" aria-hidden="true" />
                اختاري الملف
              </span>
            </label>
          </div>
          {error && (
            <div className="mt-4">
              <Note tone="danger" role="alert">
                {error.message}
              </Note>
            </div>
          )}
        </Card>
      )}

      {step === 1 && data && book && file && (
        <>
          <Card>
            <div className="grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
              <div>
                <div className="text-sm text-muted">الملف</div>
                <div className="font-medium" dir="auto">
                  {file.name}
                </div>
                <div className="num text-sm text-muted">{formatCount(data.rows.length)} صف</div>
              </div>
              {book.SheetNames.length > 1 && (
                <SelectField
                  label="الورقة"
                  value={sheet}
                  options={book.SheetNames.map((n) => ({ value: n, label: n }))}
                  onChange={(e) => chooseSheet(book, e.target.value)}
                />
              )}
              {hasMoney && (
                <DateField
                  label="تاريخ آخر تحديث للملف"
                  hint="تاريخ الدفعات اللي ما إلها تاريخ بوليصة. قبل اليوم."
                  required
                  max={yesterday}
                  value={balanceDate}
                  onChange={(e) => setBalanceDate(e.target.value)}
                />
              )}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={reset}>
                ملف ثاني
              </Button>
            </div>
          </Card>

          {data.headers.length === 0 ? (
            <Note tone="warn">هالورقة فاضية. اختاري ورقة ثانية.</Note>
          ) : (
            <>
              <Card padded={false}>
                <CardHeader title="مطابقة الأعمدة" />
                {savedName && (
                  <div className="px-[22px] pb-3">
                    <Note tone="info">استعملنا المطابقة المحفوظة «{savedName}». غيّري اللي بدك إياه.</Note>
                  </div>
                )}
                <ColumnMapper headers={data.headers} samples={samples} mapping={mapping} onChange={setMapping} />
                <div className="grid gap-3 px-[22px] py-4 sm:grid-cols-[auto_1fr] sm:items-end">
                  <CheckboxField
                    label="احفظي المطابقة للملفات اللي إلها نفس الأعمدة"
                    checked={keepMapping}
                    onChange={(e) => setKeepMapping(e.target.checked)}
                  />
                  {keepMapping && (
                    <TextField label="اسم المطابقة" value={mappingName} maxLength={100} onChange={(e) => setMappingName(e.target.value)} />
                  )}
                </div>
              </Card>

              <Card padded={false}>
                <CardHeader title={`معاينة أول ${Math.min(20, data.rows.length)} صف`} />
                <div className="relative max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="معاينة">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr>
                        <th className="bg-table-head px-3 py-2 text-start font-semibold text-muted">الصف</th>
                        {fieldsShown.map(([col, f]) => (
                          <th key={col} className="bg-table-head px-3 py-2 text-start font-semibold text-muted">
                            {FIELD_LABEL[f]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.slice(0, 20).map((r) => (
                        <tr key={r.rowNo} className="border-t border-line">
                          <td className="num px-3 py-2 text-muted">{r.rowNo}</td>
                          {fieldsShown.map(([col]) => (
                            <td key={col} className="px-3 py-2" dir="auto">
                              {r.raw[col] ?? <span className="text-muted">—</span>}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="px-[22px] py-3 text-sm text-muted">
                  القيم هون زي ما هي بالملف. التواريخ والأرقام بتنقرأ وبتنفحص بالخطوة الجاية، وكل غلط بيطلعلك بالعربي.
                </p>
              </Card>

              <Note tone="secure">الملف الأصلي بينحفظ زي ما هو، وما في إشي قديم بيتغيّر بدون موافقتك.</Note>

              {error && (
                <Note tone="danger" role="alert">
                  {error.message}
                </Note>
              )}
              <div className="flex flex-wrap gap-2">
                {askRepeat ? (
                  <Button variant="primary" onClick={() => send(true)}>
                    آه، ارفعيه كمان مرة
                  </Button>
                ) : (
                  <Button variant="primary" onClick={() => send(false)} disabled={!mapped.includes("name") || (hasMoney && !balanceDate)}>
                    ابعتي {formatCount(data.rows.length)} صف للفحص
                  </Button>
                )}
                {!mapped.includes("name") && <span className="self-center text-sm text-danger">اختاري عمود الاسم أول.</span>}
              </div>
            </>
          )}
        </>
      )}

      {progress && (
        <Card>
          <div className="flex flex-col gap-3" role="status" aria-live="polite">
            <div className="flex items-center gap-2 font-medium">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              {progress.label}
            </div>
            <progress className="h-2 w-full accent-ink" value={progress.done} max={Math.max(progress.total, 1)} />
            <div className="num text-sm text-muted">
              {formatCount(progress.done)} من {formatCount(progress.total)}
            </div>
            <div>
              <Button variant="secondary" size="sm" onClick={() => (stopRef.current = true)}>
                وقّفي
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/Button";
import { ConfirmInline } from "@/components/ConfirmInline";
import { DateField } from "@/components/Field";
import { Note } from "@/components/Note";
import {
  abandonImport,
  autoDecideImport,
  commitImportRows,
  finishImportCommit,
  setImportBalanceDate,
  skipWaitingRows,
  startImportCommit,
  validateImport,
} from "@/lib/actions/import";
import { formatCount } from "@/lib/format";
import type { ImportJobDetail } from "@/lib/queries/types";

// The import's buttons (8.5, 8.6): the balance date, checking again, the manager's commit
// (500 rows a call, then the reconciliation), and giving the import up.

export function ImportActions({ job, isOwner, yesterday }: { job: ImportJobDetail; isOwner: boolean; yesterday: string }) {
  const router = useRouter();
  const [balanceDate, setBalanceDate] = useState(job.balanceDate ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ready = job.rows - job.waiting - job.skipped - (job.counts.excluded ?? 0) - (job.counts.imported ?? 0);
  const inReview = job.status === "review" && !job.archived;
  const unfinishedCheck = (job.status === "validating" || job.status === "uploading") && !job.archived;
  const unfinishedCommit = job.status === "committing";

  async function runChecks() {
    setError(null);
    let after = 0;
    for (;;) {
      setBusy(`عم نفحص… (لحد الصف ${formatCount(after)})`);
      const res = await validateImport(job.id, after);
      if (!res.ok) {
        setBusy(null);
        return setError(res.error.message);
      }
      if (res.data.done) break;
      after = res.data.lastRow;
    }
    setBusy(null);
    router.refresh();
  }

  async function commit(resume: boolean) {
    setError(null);
    if (!resume) {
      // The file is the source: whatever still waits is decided the way it says, then in it goes.
      setBusy("عم نقرّر الصفوف حسب الملف…");
      const decided = await autoDecideImport(job.id);
      if (!decided.ok) {
        setBusy(null);
        return setError(decided.error.message);
      }
      setBusy("عم نبدأ الاعتماد…");
      const start = await startImportCommit(job.id);
      if (!start.ok) {
        setBusy(null);
        return setError(start.error.message);
      }
    }
    let after = 0;
    for (;;) {
      setBusy(`عم نستورد… (لحد الصف ${formatCount(after)})`);
      const res = await commitImportRows(job.id, after);
      if (!res.ok) {
        setBusy(null);
        return setError(`${res.error.message} اللي انستورد بضل، وبتقدري تكمّلي.`);
      }
      if (res.data.done) break;
      after = res.data.lastRow;
    }
    setBusy("عم نطابق العدد والمبالغ…");
    const done = await finishImportCommit(job.id);
    setBusy(null);
    if (!done.ok) return setError(done.error.message);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      {busy && (
        <div className="flex items-center gap-2 font-medium" role="status" aria-live="polite">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          {busy}
        </div>
      )}
      {error && (
        <Note tone="danger" role="alert">
          {error}
        </Note>
      )}

      {unfinishedCheck && job.status === "validating" && (
        <Button variant="primary" onClick={runChecks} disabled={!!busy}>
          كمّلي الفحص
        </Button>
      )}

      {inReview && job.hasMoney && (
        <form
          className="flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            const res = await setImportBalanceDate(job.id, balanceDate);
            if (!res.ok) setError(res.error.message);
            else router.refresh();
          }}
        >
          <DateField
            label="تاريخ آخر تحديث للملف"
            hint="تاريخ الدفعات اللي ما إلها تاريخ بوليصة."
            required
            max={yesterday}
            value={balanceDate}
            onChange={(e) => setBalanceDate(e.target.value)}
          />
          {balanceDate !== (job.balanceDate ?? "") && (
            <Button type="submit" size="sm" variant="secondary">
              احفظي التاريخ
            </Button>
          )}
        </form>
      )}

      {inReview && (
        <>
          {job.waiting > 0 && (
            <>
              <Note tone="warn">
                في {formatCount(job.waiting)} صف لسا بدهم قرار قبل الاعتماد. صححي اللي بتعرفيه، والباقي استبعديه مرة وحدة.
              </Note>
              <ConfirmInline
                label={`استبعدي الـ${formatCount(job.waiting)} صف الباقيين`}
                confirmLabel="آه، استبعديهم"
                variant="secondary"
                warning="ما بيدخلوا النظام هلأ. بضلوا محفوظين هون تحت «مستبعدة» بكل خاناتهم، عشان تضيفيهم بإيدك بعدين."
                onConfirm={async () => {
                  const res = await skipWaitingRows(job.id);
                  if (!res.ok) return { ok: false, message: res.error.message };
                  router.refresh();
                }}
              />
            </>
          )}
          {isOwner ? (
            <ConfirmInline
              label={`استيراد ${formatCount(Math.max(ready, 0))} صف`}
              confirmLabel="آه، استوردي"
              variant="primary"
              warning="الصفوف بتدخل النظام: عملاء وسيارات وبوالص وذمم ودفعات. بعدها تقرير المطابقة. الدفعات ما بتنمسح بعد هيك، والتصحيح بقيد عكسي."
              onConfirm={async () => {
                if (job.waiting > 0) return { ok: false, message: "في صفوف لسا بدها قرار." };
                await commit(false);
              }}
            />
          ) : (
            <Note tone="info">الاعتماد للمدير. لما تخلصي المراجعة، احكيله.</Note>
          )}
          <Button variant="secondary" size="sm" onClick={runChecks} disabled={!!busy}>
            افحصي الكل من جديد
          </Button>
        </>
      )}

      {unfinishedCommit && isOwner && (
        <Button variant="primary" onClick={() => commit(true)} disabled={!!busy}>
          كمّلي الاعتماد
        </Button>
      )}

      {(inReview || unfinishedCheck) && (
        <ConfirmInline
          label="إلغاء الاستيراد"
          confirmLabel="ألغي الاستيراد"
          requireReason
          warning="ما في إشي دخل النظام. الاستيراد بضل بالقائمة ملغي، والملف الأصلي محفوظ."
          onConfirm={async (reason) => {
            const res = await abandonImport(job.id, reason);
            if (!res.ok) return { ok: false, message: res.error.message };
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

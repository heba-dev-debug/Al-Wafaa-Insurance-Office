import Link from "next/link";
import { FileSpreadsheet, Plus } from "lucide-react";
import { ButtonLink } from "@/components/Button";
import { Card } from "@/components/Card";
import { DateText } from "@/components/DateText";
import { EmptyState } from "@/components/EmptyState";
import { Note } from "@/components/Note";
import { PageHeader } from "@/components/PageHeader";
import { StatusTag, type StatusTone } from "@/components/StatusTag";
import { formatCount } from "@/lib/format";
import { JOB_STATUS_LABEL } from "@/lib/import";
import type { ImportJobRow, ImportJobStatus } from "@/lib/queries/types";

// The imports (8.2): every file brought in from Excel, newest first, and its state.

const TONE: Record<ImportJobStatus, StatusTone> = {
  uploading: "neutral",
  validating: "neutral",
  review: "warn",
  committing: "info",
  done: "ok",
  failed: "danger",
};

export function ImportList({ jobs }: { jobs: ImportJobRow[] }) {
  return (
    <>
      <PageHeader
        title="استيراد من Excel"
        actions={
          <ButtonLink href="/import/new" variant="primary" icon={<Plus className="size-4" aria-hidden="true" />}>
            استيراد جديد
          </ButtonLink>
        }
      />
      <Note tone="secure">
        ملف Excel هو المرجع: بيدخل زي ما هو. الصف اللي فيه نقص (بدون اسم، رقم أو مبلغ مش مفهوم) بيدخل لحاله، واللي ما انقرأ بينكتب
        بملاحظات العميل. بس اضغطي «استيراد» مرة وحدة، وبعدها تقرير المطابقة: العدد ومجموع المبالغ.
      </Note>
      <Card padded={false}>
        {jobs.length === 0 ? (
          <EmptyState icon={FileSpreadsheet} title="ما في استيراد لسا" text="ابدئي بـ «استيراد جديد» واختاري ملف Excel." />
        ) : (
          <div className="relative max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="الاستيراد">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {["الملف", "الصفوف", "الحالة", "بدأه", "التاريخ"].map((h) => (
                    <th key={h} className="bg-table-head px-4 py-2.5 text-start text-sm font-semibold text-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => (
                  <tr key={j.id} className="border-t border-line">
                    <td className="px-4 py-3">
                      <Link href={`/import/${j.id}`} className="font-medium text-info hover:underline" dir="auto">
                        {j.fileName}
                      </Link>
                      {j.sheet && <div className="text-sm text-muted">ورقة «{j.sheet}»</div>}
                    </td>
                    <td className="num px-4 py-3">{formatCount(j.rows)}</td>
                    <td className="px-4 py-3">
                      {j.archived ? <StatusTag tone="neutral">ملغي</StatusTag> : <StatusTag tone={TONE[j.status]}>{JOB_STATUS_LABEL[j.status]}</StatusTag>}
                      {!j.archived && (j.status === "review" || j.status === "validating") && (
                        <div className="mt-1 text-sm text-warn">لسا ما دخل النظام: افتحيه واعتمديه</div>
                      )}
                    </td>
                    <td className="px-4 py-3">{j.createdBy ?? "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <DateText value={j.createdAt} style="datetime" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

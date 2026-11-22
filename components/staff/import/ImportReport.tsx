import { Card, CardHeader } from "@/components/Card";
import { Note } from "@/components/Note";
import { formatAmount, formatCount } from "@/lib/format";
import type { ImportMoneyLine, ImportResult } from "@/lib/queries/types";

// «تقرير المطابقة» (8.6, DATA-IMPORT.md 6): what Excel said against what the system has now.
// Every number here comes from the database (import_commit_finish); nothing is added up here.

const CURRENCY: Record<string, string> = { ILS: "شيكل", JOD: "دينار", USD: "دولار" };

function MoneyRow({ label, line }: { label: string; line: ImportMoneyLine }) {
  const off = line.difference !== "0.00";
  return (
    <tr className="border-t border-line">
      <th scope="row" className="px-4 py-2.5 text-start font-medium">
        {label}
      </th>
      <td className="num px-4 py-2.5">{formatAmount(line.excel)}</td>
      <td className="num px-4 py-2.5 text-muted">{line.left_out ? formatAmount(line.left_out) : "—"}</td>
      <td className="num px-4 py-2.5 text-muted">{line.corrected ? formatAmount(line.corrected) : "—"}</td>
      <td className="num px-4 py-2.5">{formatAmount(line.system)}</td>
      <td className={`num px-4 py-2.5 font-semibold ${off ? "text-danger" : "text-ok"}`}>{formatAmount(line.difference)}</td>
    </tr>
  );
}

export function ImportReport({ result }: { result: ImportResult }) {
  const c = result.counts;
  return (
    <Card padded={false}>
      <CardHeader title="تقرير المطابقة" />
      <div className="flex flex-col gap-4 px-[22px] pb-5">
        {result.ok ? (
          <Note tone="secure">المطابقة سليمة: العدد ومجموع المبالغ زي الملف بالزبط.</Note>
        ) : (
          <Note tone="danger" title="في فرق بالمطابقة">
            الاستيراد ما تسكّر. راجعي الأرقام تحت، وما تعتمدي على البيانات المستوردة قبل ما يتبيّن السبب.
          </Note>
        )}

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["الصفوف بالملف", c.read],
            ["انستوردت", c.imported],
            ["استبعدناها", c.excluded],
            ["ما انحفظت", c.rejected],
            ["عملاء جداد", c.customers_new],
            ["عملاء انضافلهم", c.customers_merged],
            ["سيارات", c.vehicles],
            ["بوالص", c.policies],
            ...(c.updated || c.unchanged
              ? [
                  ["عملاء تحدّثوا", c.updated ?? 0],
                  ["ما تغيّروا", c.unchanged ?? 0],
                ]
              : []),
          ].map(([label, n]) => (
            <div key={label as string} className="rounded-card border border-line px-4 py-3">
              <dt className="text-sm text-muted">{label}</dt>
              <dd className="num m-0 text-lg font-semibold">{formatCount(Number(n))}</dd>
            </div>
          ))}
        </dl>

        {result.updates && result.updates.rows > 0 && (
          <Note tone={result.updates.mismatches.length ? "danger" : "secure"} title="التحديث اليومي">
            {formatCount(result.updates.rows)} عميل من استيراد سابق: {formatCount(result.updates.increases)} انضافلهم ذمة بالفرق،
            و{formatCount(result.updates.payments)} انسجّلتلهم دفعة بالفرق.{" "}
            {result.updates.mismatches.length
              ? `${formatCount(result.updates.mismatches.length)} عميل اللي عليه بالنظام مش زي الملف: الصفوف ${result.updates.mismatches.map((m) => m.row).join("، ")}.`
              : "كل واحد منهم عليه بالنظام نفس اللي بالملف."}
          </Note>
        )}

        {Object.entries(result.money).map(([cur, m]) => (
          <div key={cur} className="relative max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label={`المبالغ بالـ${CURRENCY[cur] ?? cur}`}>
            <table className="w-full border-collapse text-sm">
              <caption className="pb-2 text-start font-semibold">المبالغ ({CURRENCY[cur] ?? cur})</caption>
              <thead>
                <tr>
                  {["", "بالملف", "مستبعد أو مرفوض", "تصحيحات", "بالنظام", "الفرق"].map((h) => (
                    <th key={h} className="bg-table-head px-4 py-2 text-start font-semibold text-muted">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <MoneyRow label="المطلوب" line={m.due} />
                <MoneyRow label="المدفوع" line={m.paid} />
                <MoneyRow label="الباقي" line={m.remaining} />
              </tbody>
            </table>
          </div>
        ))}
        <p className="text-sm text-muted">
          الفرق = الملف − المستبعد + التصحيحات − النظام، ولازم يكون صفر بكل سطر. بعد الاستيراد: المكتب بيراجع هالتقرير وعيّنة من 20 عميل،
          وبيوقّع عليه.
        </p>
      </div>
    </Card>
  );
}

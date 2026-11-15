"use client";

import { Button } from "@/components/Button";
import { inputClass } from "@/components/Field";
import { FIELD_GROUPS, FIELD_LABEL, type ImportField, type ImportMapping, type ImportTarget } from "@/lib/import";

// «مطابقة الأعمدة» (8.2): each column of the file → a field in the system, or "تجاهل".
// A field already taken by another column is shown as taken, so nothing is matched twice; only
// the notes take several columns (an old ledger's many columns of dates and remarks).

export function ColumnMapper({
  headers,
  samples,
  mapping,
  onChange,
}: {
  headers: string[];
  /** A few values from each column, to recognise it. */
  samples: Record<string, string[]>;
  mapping: ImportMapping;
  onChange: (mapping: ImportMapping) => void;
}) {
  const taken = new Map<ImportField, string>();
  for (const [col, f] of Object.entries(mapping)) if (f !== "ignore" && f !== "notes") taken.set(f, col);
  const ignored = headers.filter((h) => (mapping[h] ?? "ignore") === "ignore");

  return (
    <>
    {ignored.length > 1 && (
      <div className="flex flex-wrap items-center gap-3 px-[22px] py-3 text-sm text-muted">
        <span>{ignored.length} عمود مش مربوطين بحقل، وبيتجاهلوا.</span>
        <Button
          type="button"
          size="sm"
          onClick={() => onChange({ ...mapping, ...Object.fromEntries(ignored.map((h) => [h, "notes" as ImportTarget])) })}
        >
          حطّيهم كلهم بملاحظات العميل
        </Button>
      </div>
    )}
    <div className="relative max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="مطابقة الأعمدة">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className="bg-table-head px-4 py-2.5 text-start text-sm font-semibold text-muted">العمود بالملف</th>
            <th className="bg-table-head px-4 py-2.5 text-start text-sm font-semibold text-muted">أمثلة منه</th>
            <th className="bg-table-head px-4 py-2.5 text-start text-sm font-semibold text-muted">الحقل بالنظام</th>
          </tr>
        </thead>
        <tbody>
          {headers.map((h) => (
            <tr key={h} className="border-t border-line">
              <td className="px-4 py-2.5 font-medium" dir="auto">
                «{h}»
              </td>
              <td className="max-w-[280px] px-4 py-2.5 text-sm text-muted">
                <span className="line-clamp-2" dir="auto">
                  {(samples[h] ?? []).join(" · ") || "—"}
                </span>
              </td>
              <td className="px-4 py-2.5">
                <select
                  aria-label={`الحقل للعمود ${h}`}
                  className={`${inputClass} min-w-[200px] pe-3`}
                  value={mapping[h] ?? "ignore"}
                  onChange={(e) => onChange({ ...mapping, [h]: e.target.value as ImportTarget })}
                >
                  <option value="ignore">تجاهل هالعمود</option>
                  {FIELD_GROUPS.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.fields.map((f) => {
                        const other = taken.get(f);
                        return (
                          <option key={f} value={f} disabled={!!other && other !== h}>
                            {FIELD_LABEL[f]}
                            {other && other !== h ? ` (مأخوذ: «${other}»)` : ""}
                          </option>
                        );
                      })}
                    </optgroup>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

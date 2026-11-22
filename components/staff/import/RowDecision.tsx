"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { TextField } from "@/components/Field";
import { Note } from "@/components/Note";
import { fixImportRow, resolveImportRow } from "@/lib/actions/import";
import { FIELD_LABEL, IMPORT_FIELDS, type ImportField } from "@/lib/import";
import { formatAmount } from "@/lib/format";
import type { ImportRowItem } from "@/lib/queries/types";

const CURRENCY: Record<string, string> = { ILS: "شيكل", JOD: "دينار", USD: "دولار" };

// One row's decision on «المراجعة» (8.5): correct it (the database checks it again at once),
// leave it out, or for a customer already in the system: merge into them or make a new one.
// Every decision is the database's to accept (import_resolve_row, import_fix_row).

const ALWAYS: ImportField[] = ["name", "phone", "expires_on", "premium", "paid", "remaining"];

export function RowDecision({ row, editable, mapped }: { row: ImportRowItem; editable: boolean; mapped: string[] }) {
  const router = useRouter();
  const [fixing, setFixing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!editable) {
    if (row.unchanged) return <span className="text-sm text-muted">ما تغيّر</span>;
    return row.resolution === "skip" ? <span className="text-sm text-muted">مستبعد</span> : null;
  }

  async function resolve(resolution: string | null) {
    setPending(true);
    setError(null);
    const res = await resolveImportRow(row.id, resolution);
    setPending(false);
    if (!res.ok) setError(res.error.message);
    else router.refresh();
  }

  // The same row as in an earlier import: out, and it stays out.
  if (row.unchanged && row.resolution === "skip") {
    return <span className="text-sm text-muted">ما تغيّر من آخر استيراد</span>;
  }

  const drop = row.update?.delta && row.update.delta.startsWith("-") ? row.update.delta.slice(1) : null;

  if (row.resolution) {
    const label =
      row.resolution === "skip"
        ? "مستبعد"
        : row.resolution === "new"
          ? "عميل جديد"
          : row.resolution === "pay"
            ? `دفعة بالفرق ${formatAmount(drop ?? "0")} ${CURRENCY[row.parsed.currency] ?? row.parsed.currency}`
            : `دمج مع ${row.match?.number ?? "العميل"}`;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{label}</span>
        <Button size="sm" variant="secondary" pending={pending} onClick={() => resolve(null)}>
          تراجعي
        </Button>
        {error && <span className="text-sm text-danger">{error}</span>}
      </div>
    );
  }

  const issueFields = row.issues.map((i) => i.field).filter((f): f is string => !!f);
  const fields = IMPORT_FIELDS.filter(
    (f) => f !== "national_id" && (ALWAYS.includes(f) ? mapped.includes(f) || issueFields.includes(f) : issueFields.includes(f) || row.fixed.includes(f)),
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {row.status !== "duplicate" || !row.match ? null : (
          <>
            <Button size="sm" variant="primary" pending={pending} onClick={() => resolve(`merge:${row.match!.customerId}`)}>
              دمج مع {row.match.number}
            </Button>
            <Button size="sm" variant="secondary" pending={pending} onClick={() => resolve("new")}>
              جديد
            </Button>
          </>
        )}
        {row.status === "conflict" && drop && (
          <Button size="sm" variant="primary" pending={pending} onClick={() => resolve("pay")}>
            سجّلي دفعة {formatAmount(drop)} {CURRENCY[row.parsed.currency] ?? row.parsed.currency}
          </Button>
        )}
        {row.status !== "duplicate" && (
          <Button size="sm" variant="secondary" onClick={() => setFixing((v) => !v)} aria-expanded={fixing}>
            تصحيح
          </Button>
        )}
        <Button size="sm" variant="danger" pending={pending} onClick={() => resolve("skip")}>
          {row.status === "duplicate" && !row.match ? "تخطّي" : "استبعاد"}
        </Button>
      </div>
      {error && <span className="text-sm text-danger">{error}</span>}
      {fixing && (
        <FixForm
          row={row}
          fields={fields}
          onDone={() => {
            setFixing(false);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function FixForm({ row, fields, onDone }: { row: ImportRowItem; fields: ImportField[]; onDone: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f, row.values[f] ?? ""])),
  );
  const [nationalId, setNationalId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(changes: Record<string, string | null>) {
    if (Object.keys(changes).length === 0) return onDone();
    setPending(true);
    setError(null);
    const res = await fixImportRow(row.id, changes);
    setPending(false);
    if (!res.ok) setError(res.error.message);
    else onDone();
  }

  return (
    <form
      className="grid min-w-[280px] gap-3 rounded-card border border-line bg-ground p-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const changes: Record<string, string | null> = {};
        for (const f of fields) if (values[f] !== (row.values[f] ?? "")) changes[f] = values[f];
        if (nationalId.trim()) changes.national_id = nationalId.trim();
        save(changes);
      }}
    >
      {fields.map((f) => (
        <div key={f} className="flex flex-col gap-1">
          <TextField
            label={FIELD_LABEL[f]}
            value={values[f]}
            dir="auto"
            onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
          />
          {row.fixed.includes(f) && (
            <button type="button" className="self-start text-xs text-info hover:underline" onClick={() => save({ [f]: null })}>
              رجّعي زي ما هو بالملف
            </button>
          )}
        </div>
      ))}
      {row.issues.some((i) => i.field === "national_id") && (
        <TextField
          label={FIELD_LABEL.national_id}
          hint={row.parsed.idLast4 ? `المسجّل بينتهي بـ ${row.parsed.idLast4}` : "الرقم ما بيظهر هون (D-28)"}
          value={nationalId}
          inputMode="numeric"
          onChange={(e) => setNationalId(e.target.value)}
        />
      )}
      {error && (
        <div className="sm:col-span-2">
          <Note tone="danger" role="alert">
            {error}
          </Note>
        </div>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" variant="primary" pending={pending}>
          احفظي وافحصي
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onDone}>
          إلغاء
        </Button>
      </div>
    </form>
  );
}

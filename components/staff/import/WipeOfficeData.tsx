"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { inputClass } from "@/components/Field";
import { formatCount } from "@/lib/format";
import { wipeOfficeData } from "@/lib/actions/import";
import type { WipeCounts } from "@/lib/queries/import";

// «مسح كل البيانات والبدء من جديد» (23/11): before a fresh import of the office's latest file.
// First what will go, then the sentence typed by hand; the database checks both and keeps a copy.

const SENTENCE = "امسح كل البيانات";

const LINES: [keyof WipeCounts, string][] = [
  ["customers", "عميل"],
  ["policies", "بوليصة"],
  ["licenses", "رخصة"],
  ["receivables", "ذمة"],
  ["payments", "دفعة"],
  ["documents", "مرفق"],
  ["imports", "استيراد"],
];

export function WipeOfficeData({ counts }: { counts: WipeCounts }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [sentence, setSentence] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const empty = LINES.every(([k]) => counts[k] === 0);

  async function wipe() {
    setPending(true);
    setError(null);
    const res = await wipeOfficeData(sentence);
    setPending(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    router.push("/import/new");
  }

  return (
    <Card className="border-note-warn-border">
      <h2 className="text-lg font-semibold text-heading">مسح كل البيانات والبدء من جديد</h2>
      <p className="mt-1 text-muted">
        قبل ما ترفعي أحدث نسخة من ملف المكتب، إذا البيانات الموجودة بدها تنمسح كلها. الموظفين والإعدادات والشركات والأنواع والدفاتر
        وسجل التعديلات بيضلوا.
      </p>

      {!open ? (
        <div className="mt-4">
          <Button variant="danger" onClick={() => setOpen(true)} disabled={empty}>
            {empty ? "ما في بيانات للمسح" : "مسح كل البيانات"}
          </Button>
        </div>
      ) : (
        <div className="mt-4 flex max-w-lg flex-col gap-3 rounded-[12px] border border-note-warn-border bg-note-warn-bg p-4 text-note-warn-text">
          <p className="flex items-start gap-2.5">
            <TriangleAlert className="mt-0.5 size-[18px] shrink-0" strokeWidth={1.7} aria-hidden="true" />
            <span>
              رح ينمسح:{" "}
              {LINES.filter(([k]) => counts[k] > 0)
                .map(([k, label]) => `${formatCount(counts[k])} ${label}`)
                .join("، ")}
              . والترقيم بيرجع من الأول. بتنحفظ نسخة من المحذوف عند المسؤولة عن النظام، بس الموقع ما بيرجّعها لحاله.
            </span>
          </p>
          <label htmlFor={`${id}-s`} className="text-[13.5px] font-medium text-text">
            للتأكيد اكتبي: <span className="font-semibold">«{SENTENCE}»</span>
          </label>
          <input
            id={`${id}-s`}
            autoFocus
            autoComplete="off"
            value={sentence}
            onChange={(e) => setSentence(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-e` : undefined}
            className={inputClass}
          />
          {error && (
            <p id={`${id}-e`} role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" pending={pending} pendingLabel="جاري المسح…" disabled={sentence.trim() !== SENTENCE} onClick={wipe}>
              امسح نهائيًا
            </Button>
            <Button
              disabled={pending}
              onClick={() => {
                setOpen(false);
                setSentence("");
                setError(null);
              }}
            >
              إلغاء
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

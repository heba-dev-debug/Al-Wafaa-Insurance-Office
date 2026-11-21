"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { Button, buttonClass } from "@/components/Button";
import { Card } from "@/components/Card";
import { ConfirmInline } from "@/components/ConfirmInline";
import { TextField } from "@/components/Field";
import { Note } from "@/components/Note";
import { mergeCustomers } from "@/lib/actions/customers";
import type { MergePreview, MergeSide } from "@/lib/queries/types";

// What moves, by table, in the office's words.
const TABLES: Record<string, string> = {
  policies: "بوالص",
  vehicles: "مركبات",
  properties: "عقارات",
  vehicle_licenses: "رخص مركبات",
  personal_licenses: "رخص شخصية",
  receivables: "ذمم",
  payments: "دفعات",
  paper_refs: "مراجع دفاتر",
  documents: "ملفات مرفوعة",
  customer_phones: "أرقام هواتف",
  customer_identities: "هويات",
  reminders: "تنبيهات",
  follow_up_tasks: "متابعات",
  contact_logs: "سجل تواصل",
  message_attempts: "رسائل",
  confirmation_links: "روابط تأكيد",
  portal_links: "روابط البوابة",
  referral_sources: "مصادر (هو اللي جابهم)",
};

/** 4.4: pick the other customer, see both side by side and what moves, then merge with a reason. */
export function MergeView({
  currentId,
  currentNumber,
  withNumber,
  notFoundNumber,
  keepOther,
  preview,
}: {
  currentId: string;
  currentNumber: string;
  withNumber: string;
  notFoundNumber: boolean;
  keepOther: boolean;
  preview: MergePreview | null;
}) {
  const router = useRouter();
  const base = `/customers/${currentId}/merge?with=${encodeURIComponent(withNumber)}`;
  const moves = preview ? Object.entries(preview.moves) : [];

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <TextField
            label={`رقم العميل المكرر مع ${currentNumber}`}
            name="with"
            defaultValue={withNumber}
            placeholder="C-00012"
            dir="ltr"
            className="max-w-60"
            required
          />
          <Button type="submit" variant="secondary">
            اعرض
          </Button>
        </form>
        {notFoundNumber && (
          <div className="mt-3">
            <Note tone="warn" role="alert">
              ما لقينا عميل بهاد الرقم، أو هو نفس العميل.
            </Note>
          </div>
        )}
      </Card>

      {preview && (
        <>
          <div className="grid gap-4 md:grid-cols-[1fr_auto_1fr] md:items-center">
            <SideCard title="بيضل (الأصلي)" side={preview.keep} tone="keep" />
            <Link
              href={keepOther ? base : `${base}&keep=other`}
              className={`${buttonClass("secondary", "sm")} self-center`}
              aria-label="بدّل: خلّي الثاني هو الأصلي"
            >
              <ArrowLeftRight className="size-4" aria-hidden="true" /> بدّل
            </Link>
            <SideCard title="بينضم وبيتأرشف (المكرر)" side={preview.merge} tone="merge" />
          </div>

          <Card className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold text-heading">
              شو رح ينتقل من <span className="num">{preview.merge.number}</span> لـ <span className="num">{preview.keep.number}</span>
            </h2>
            {moves.length === 0 ? (
              <p className="text-muted">ما عليه ولا سجل، بس بيتأرشف.</p>
            ) : (
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {moves.map(([t, n]) => (
                  <li key={t} className="flex justify-between rounded-[10px] border border-line px-3 py-2">
                    <span>{TABLES[t] ?? t}</span>
                    <b className="num">{n}</b>
                  </li>
                ))}
              </ul>
            )}
            <Note tone="info">
              الذمم والدفعات بتنتقل زي ما هي: المبالغ والأرقام والسندات ما بتتغيّر، والكشف والرصيد بيصيروا على الأصلي. ولو في
              نفس الرقم أو هويتين، بنخلّي تبعات الأصلي. وكل إشي بينسجّل بسجل التعديلات مع السبب.
            </Note>
            {preview.keep.archived || preview.merge.archived ? (
              <Note tone="warn">واحد من العميلين مؤرشف أو مدموج من قبل، فما بينفع الدمج.</Note>
            ) : (
              <div className="self-start">
                <ConfirmInline
                  label="ادمج العميلين"
                  confirmLabel={`ادمج ${preview.merge.number} بـ ${preview.keep.number}`}
                  variant="danger"
                  requireReason
                  reasonLabel="سبب الدمج"
                  warning={`${preview.merge.name} (${preview.merge.number}) رح يتأرشف، وكل سجلاته بتصير على ${preview.keep.name} (${preview.keep.number}). الدمج ما بيرجع.`}
                  onConfirm={async (reason) => {
                    const res = await mergeCustomers(preview.keep.id, preview.merge.id, reason);
                    if (!res.ok) return { ok: false, message: res.error.message };
                    router.push(`/customers/${preview.keep.id}`);
                    return { ok: true };
                  }}
                />
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function SideCard({ title, side, tone }: { title: string; side: MergeSide; tone: "keep" | "merge" }) {
  return (
    <Card className={`flex flex-col gap-1 ${tone === "keep" ? "border-ok" : "border-danger-border"}`}>
      <div className={`text-sm ${tone === "keep" ? "text-ok" : "text-danger"}`}>{title}</div>
      <div className="text-lg font-semibold text-heading">{side.name}</div>
      <Link href={`/customers/${side.id}`} target="_blank" className="num text-muted hover:underline">
        {side.number}
      </Link>
    </Card>
  );
}

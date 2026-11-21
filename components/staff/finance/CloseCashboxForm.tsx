"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { Button } from "@/components/Button";
import { TextArea } from "@/components/Field";
import { MoneyField } from "@/components/MoneyField";
import { Note } from "@/components/Note";
import { closeCashbox } from "@/lib/actions/finance";
import type { CashAmount, CashCount, Money, PaymentMethod } from "@/lib/queries/types";

// "إغلاق اليوم" (5.5): one box per method and currency received (cash in shekels always), what's
// in hand. The server works out the difference and saves it once (D-39), so this asks to confirm.

const LABEL: Record<PaymentMethod, string> = { cash: "نقدي", cheque: "شيك", transfer: "تحويل", card: "بطاقة" };
const CURRENCY: Record<Money["currency"], string> = { ILS: "شيكل", JOD: "دينار", USD: "دولار" };

type Row = { method: PaymentMethod; currency: Money["currency"] };

export function CloseCashboxForm({ date, received }: { date: string; received: (CashAmount & { count: number })[] }) {
  const router = useRouter();
  const rows: Row[] = received.map((r) => ({ method: r.method, currency: r.amount.currency }));
  if (!rows.some((r) => r.method === "cash" && r.currency === "ILS")) rows.unshift({ method: "cash", currency: "ILS" });

  const [values, setValues] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const k = (r: Row) => `${r.method}:${r.currency}`;
  const missing = rows.filter((r) => !values[k(r)]);

  async function submit() {
    setPending(true);
    setError(null);
    const counted: CashCount = {};
    for (const r of rows) counted[r.method] = { ...counted[r.method], [r.currency]: values[k(r)] };
    const result = await closeCashbox(date, counted, note);
    setPending(false);
    if (!result.ok) {
      setError(result.error.message);
      setConfirming(false);
      return;
    }
    router.refresh();
  }

  return (
    <form
      className="space-y-4 border-t border-line px-[22px] py-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (missing.length) {
          setError("اكتبي المبلغ اللي بإيدك لكل طريقة، ولو صفر.");
          return;
        }
        setError(null);
        setConfirming(true);
      }}
    >
      <h3 className="font-semibold text-heading">إغلاق اليوم: شو بإيدك؟</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        {rows.map((r) => (
          <MoneyField
            key={k(r)}
            label={`${LABEL[r.method]} (${CURRENCY[r.currency]})`}
            currency={r.currency}
            required
            value={values[k(r)] ?? ""}
            onChange={(amount) => {
              setValues((v) => ({ ...v, [k(r)]: amount }));
              setConfirming(false);
            }}
          />
        ))}
      </div>
      <TextArea
        label="ملاحظة"
        hint="إذا في فرق، اكتبي سببه إذا بتعرفيه."
        value={note}
        maxLength={1000}
        onChange={(e) => {
          setNote(e.target.value);
          setConfirming(false);
        }}
      />
      {error && (
        <Note tone="danger" role="alert">
          {error}
        </Note>
      )}
      {confirming ? (
        <div className="space-y-3">
          <Note tone="warn" title="متأكدة؟">
            بعد الإغلاق ما بتقدري تعدّلي المبالغ. النظام بيحسب الفرق وبيحفظه زي ما هو.
          </Note>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" pending={pending} onClick={submit} icon={<Lock className="size-4" aria-hidden="true" />}>
              أكّدي وسكّري اليوم
            </Button>
            <Button onClick={() => setConfirming(false)} disabled={pending}>
              رجوع
            </Button>
          </div>
        </div>
      ) : (
        <Button type="submit" variant="primary" icon={<Lock className="size-4" aria-hidden="true" />}>
          إغلاق اليوم
        </Button>
      )}
    </form>
  );
}

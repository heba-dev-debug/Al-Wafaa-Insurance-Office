"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/Button";
import { Card, CardHeader } from "@/components/Card";
import { inputClass } from "@/components/Field";
import { Note } from "@/components/Note";
import { convertAmount, setOfficeRate } from "@/lib/actions/rates";
import { formatAmount, formatDate } from "@/lib/format";
import type { ExchangeRate } from "@/lib/queries/types";

// «أسعار الصرف اليوم» (D-49): the bank's rate comes every morning by itself; whoever has finance
// confirms it or types the office's own, and anyone converts an amount here. The debt and the
// payment keep their own currency (D-14): this only says what an amount is worth today.

const NAME: Record<string, string> = { ILS: "شيكل", USD: "دولار", JOD: "دينار" };

export function RatesCard({ rates, canSet }: { rates: ExchangeRate[]; canSet: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(rates.map((r) => [r.currency, r.rate ?? r.bankRate ?? ""])),
  );
  const [saving, setSaving] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [amount, setAmount] = useState("");
  const [from, setFrom] = useState("JOD");
  const [to, setTo] = useState("ILS");
  // Each currency on its own line with its amount (24/11): mixed in one line, RTL scrambled them.
  const [result, setResult] = useState<{ currency: string; amount: string }[] | null>(null);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);

  async function confirm(currency: string) {
    setSaving(currency);
    setErrors((e) => ({ ...e, [currency]: "" }));
    const res = await setOfficeRate(currency, values[currency] ?? "");
    setSaving(null);
    if (!res.ok) setErrors((e) => ({ ...e, [currency]: res.error.message }));
    else router.refresh();
  }

  async function convert(e: React.FormEvent) {
    e.preventDefault();
    setConverting(true);
    setConvertError(null);
    setResult(null);
    const res = await convertAmount(amount, from, to);
    setConverting(false);
    if (!res.ok) setConvertError(res.error.message);
    else
      setResult([
        { currency: from, amount: formatAmount(amount) },
        { currency: to, amount: formatAmount(res.data.amount) },
      ]);
  }

  const missing = rates.filter((r) => !r.confirmedToday);

  return (
    <Card padded={false}>
      <CardHeader title="أسعار الصرف اليوم" />
      <div className="flex flex-col gap-4 px-[22px] pb-5">
        {canSet && missing.length > 0 && (
          <Note tone="warn">سعر {missing.map((r) => NAME[r.currency]).join(" و")} لليوم لسا ما تأكّد. أكّدي سعر البنك أو اكتبي سعر المكتب.</Note>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {rates.map((r) => (
            <div key={r.currency} className="flex flex-col gap-2 rounded-card border border-line px-4 py-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-heading">{NAME[r.currency]}</span>
                <span className="text-sm text-muted">
                  {r.confirmedToday ? "سعر المكتب اليوم" : r.source === "bank" ? `سعر البنك ${r.rateOn ? formatDate(r.rateOn) : ""}` : "ما في سعر لسا"}
                </span>
              </div>
              <div className="num text-xl font-semibold" dir="ltr">
                {r.rate ? `1 ${r.currency} = ${r.rate.replace(/0+$/, "").replace(/\.$/, "")} ₪` : "—"}
              </div>
              {r.bankRate && r.confirmedToday && (
                <div className="text-sm text-muted">
                  سعر البنك: <span className="num">{r.bankRate.replace(/0+$/, "").replace(/\.$/, "")}</span>
                </div>
              )}
              {canSet && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor={`rate-${r.currency}`}>
                    سعر {NAME[r.currency]} بالشيكل
                  </label>
                  <input
                    id={`rate-${r.currency}`}
                    className={`${inputClass} num max-w-[9rem]`}
                    dir="ltr"
                    inputMode="decimal"
                    value={values[r.currency] ?? ""}
                    onChange={(e) => setValues((v) => ({ ...v, [r.currency]: e.target.value }))}
                    aria-invalid={errors[r.currency] ? true : undefined}
                  />
                  <Button size="sm" variant={r.confirmedToday ? "secondary" : "gold"} pending={saving === r.currency} onClick={() => confirm(r.currency)}>
                    {r.confirmedToday ? "عدّلي" : "أكّدي سعر اليوم"}
                  </Button>
                  {errors[r.currency] && <span className="w-full text-sm text-danger">{errors[r.currency]}</span>}
                </div>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={convert} className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="conv-amount" className="text-sm font-medium">
              حوّلي مبلغ
            </label>
            <input
              id="conv-amount"
              className={`${inputClass} num max-w-[10rem]`}
              dir="ltr"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
            />
          </div>
          <label className="sr-only" htmlFor="conv-from">
            من
          </label>
          <select id="conv-from" className={`${inputClass} max-w-[7rem]`} value={from} onChange={(e) => setFrom(e.target.value)}>
            {["JOD", "USD", "ILS"].map((c) => (
              <option key={c} value={c}>
                {NAME[c]}
              </option>
            ))}
          </select>
          <span className="pb-3 text-muted">←</span>
          <label className="sr-only" htmlFor="conv-to">
            إلى
          </label>
          <select id="conv-to" className={`${inputClass} max-w-[7rem]`} value={to} onChange={(e) => setTo(e.target.value)}>
            {["ILS", "JOD", "USD"].map((c) => (
              <option key={c} value={c}>
                {NAME[c]}
              </option>
            ))}
          </select>
          <Button type="submit" variant="secondary" pending={converting}>
            احسبي
          </Button>
        </form>
        {result && (
          <dl className="m-0 flex max-w-xs flex-col gap-1.5" role="status">
            {result.map((r, i) => (
              <div key={i} className="flex items-baseline justify-between gap-4 border-b border-line pb-1.5 last:border-0">
                <dt className="text-muted">{i === 0 ? `المبلغ بالـ${NAME[r.currency]}` : `بالـ${NAME[r.currency]}`}</dt>
                <dd className="num m-0 text-lg font-semibold" dir="ltr">
                  {r.amount}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {convertError && <p className="m-0 text-sm text-danger">{convertError}</p>}
        <p className="m-0 text-sm text-muted">الذمة والدفعة بيضلّوا بعملتهم. هاد الحساب للمعرفة بس، وما بينحفظ.</p>
      </div>
    </Card>
  );
}

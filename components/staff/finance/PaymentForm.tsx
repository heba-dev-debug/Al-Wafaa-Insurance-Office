"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, buttonClass } from "@/components/Button";
import { CheckboxField, DateField, SelectField, TextArea, TextField } from "@/components/Field";
import { FileDrop } from "@/components/FileDrop";
import { FormActions, FormGrid, FormSection } from "@/components/FormSection";
import { MoneyField } from "@/components/MoneyField";
import { MoneyText } from "@/components/MoneyText";
import { Note } from "@/components/Note";
import { PhoneInput } from "@/components/PhoneInput";
import { RadioChips } from "@/components/RadioChips";
import { uploadDocument } from "@/lib/actions/archive";
import { previewPayment, recordPayment } from "@/lib/actions/finance";
import { formatCount, formatDate } from "@/lib/format";
import type { LedgerOption, Money, OpenReceivable, PaymentInput, PaymentMethod, PaymentPreview } from "@/lib/queries/types";

// Record a payment (5.2): the form, and beside it the database's own summary before saving.
// Every number in the summary comes from previewPayment (record_payment without saving), so
// what you see is exactly what gets saved (D-15, D-36).

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "نقدي" },
  { value: "transfer", label: "تحويل" },
  { value: "cheque", label: "شيك" },
  { value: "card", label: "بطاقة" },
];

const CURRENCIES: { value: Money["currency"]; label: string }[] = [
  { value: "ILS", label: "شيكل ₪" },
  { value: "JOD", label: "دينار" },
  { value: "USD", label: "دولار $" },
];

const RELATIONS = ["ابنه", "بنته", "أبوه", "أخوه", "زوجته", "زوجها", "الشركة اللي بيشتغل فيها", "غيره"].map((r) => ({
  value: r,
  label: r,
}));

const AUTO = "auto";

export function PaymentForm({
  customer,
  receivables,
  ledgers,
  initialReceivableId,
  receiverName,
}: {
  customer: { id: string; number: string; name: string };
  receivables: OpenReceivable[];
  ledgers: LedgerOption[];
  initialReceivableId: string | null;
  receiverName: string;
}) {
  const router = useRouter();
  const startOn =
    initialReceivableId && receivables.some((r) => r.id === initialReceivableId)
      ? initialReceivableId
      : receivables.length === 1
        ? receivables[0].id
        : AUTO;

  const [target, setTarget] = useState(startOn);
  const [amount, setAmount] = useState("");
  const [autoCurrency, setAutoCurrency] = useState<Money["currency"]>(receivables[0]?.due.currency ?? "ILS");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [chequeNo, setChequeNo] = useState("");
  const [bank, setBank] = useState("");
  const [chequeDue, setChequeDue] = useState("");
  const [reference, setReference] = useState("");
  const [paidAt, setPaidAt] = useState("");
  const [payerKind, setPayerKind] = useState<"customer" | "other">("customer");
  const [payerName, setPayerName] = useState("");
  const [payerRelation, setPayerRelation] = useState("");
  const [payerPhone, setPayerPhone] = useState("");
  const [asCredit, setAsCredit] = useState(false);
  const [ledgerId, setLedgerId] = useState(ledgers[0]?.id ?? "");
  const [page, setPage] = useState("");
  const [line, setLine] = useState("");
  const [receiptNo, setReceiptNo] = useState("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File[]>([]); // optional: the receipt or the cheque, uploaded after the save

  const [preview, setPreview] = useState<PaymentPreview | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const selected = receivables.find((r) => r.id === target) ?? null;
  const currency: Money["currency"] = selected?.due.currency ?? autoCurrency;
  const hasPaperRef = Boolean(ledgerId && (page || receiptNo));

  const localErrors: Record<string, string | undefined> = {
    amount: amount ? undefined : "اكتبي المبلغ.",
    payerName: payerKind === "other" && payerName.trim().length < 2 ? "اكتبي اسم اللي دفع عن العميل." : undefined,
    page: !hasPaperRef
      ? undefined
      : !/^\d{1,5}$/.test(page)
        ? "رقم الصفحة لازم ينكتب مع المرجع الورقي."
        : Number(page) < 1 || Number(page) > 10000
          ? "رقم الصفحة لازم يكون بين 1 و10000."
          : undefined,
    line: !line ? undefined : !/^\d{1,4}$/.test(line) ? "السطر رقم بس." : Number(line) < 1 || Number(line) > 1000 ? "رقم السطر لازم يكون بين 1 و1000." : undefined,
    payerPhone:
      payerKind === "other" && payerPhone && !/^\+[1-9]\d{7,14}$/.test(payerPhone) ? "رقم الموبايل ناقص. اكتبيه كامل أو امسحيه." : undefined,
  };
  const errorFor = (key: string) => errors[key] ?? (touched[key] ? localErrors[key] : undefined);
  const touch = (key: string) => () => setTouched((t) => ({ ...t, [key]: true }));

  function buildInput(): PaymentInput {
    return {
      customerId: customer.id,
      amount,
      currency,
      method,
      methodDetails:
        method === "cheque"
          ? { chequeNo, bank, dueOn: chequeDue }
          : method === "transfer" || method === "card"
            ? { reference }
            : {},
      paidAt: paidAt || null,
      receivableId: target === AUTO ? null : target,
      payer:
        payerKind === "other"
          ? { kind: "other", name: payerName.trim(), relation: payerRelation || null, phone: payerPhone || null }
          : { kind: "customer" },
      asCredit,
      note: note.trim() || null,
      paperRef: hasPaperRef
        ? { ledgerId, page: Number(page), line: line ? Number(line) : null, receiptNo: receiptNo.trim() || null }
        : null,
    };
  }

  // The summary updates a moment after typing stops. Only the latest answer counts.
  const ask = useRef(0);
  const previewKey = JSON.stringify([target, amount, currency, asCredit, paidAt, ledgerId, receiptNo, page, line, payerKind, payerName.trim().length > 1, payerPhone]);
  useEffect(() => {
    if (!amount) return;
    const id = ++ask.current;
    const timer = setTimeout(async () => {
      const result = await previewPayment(buildInput());
      if (id !== ask.current) return;
      if (result.ok) {
        setPreview(result.data);
        setErrors({});
      } else {
        setPreview(null);
        setErrors(result.error.field ? { [result.error.field]: result.error.message } : {});
      }
    }, 400);
    return () => clearTimeout(timer);
    // buildInput reads the same state previewKey lists.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    setTouched({ amount: true, payerName: true, page: true, line: true, payerPhone: true });
    if (Object.values(localErrors).some(Boolean)) {
      setFormError("في خانات بدها تتعبّى قبل الحفظ.");
      return;
    }
    setPending(true);
    setFormError(null);
    const result = await recordPayment(buildInput());
    if (result.ok) {
      // The payment is saved either way; a photo that didn't go up can be added on the payment's page.
      let photoFailed = false;
      if (photo[0]) {
        const form = new FormData();
        form.set("file", photo[0]);
        form.set("kind", "payment");
        form.set("id", result.data.id);
        photoFailed = !(await uploadDocument(form)).ok;
      }
      router.push(`/finance/payments/${result.data.id}?saved=1${photoFailed ? "&photo=failed" : ""}`);
      router.refresh();
      return;
    }
    setPending(false);
    setFormError(result.error.message);
    if (result.error.field) setErrors({ [result.error.field]: result.error.message });
  }

  return (
    <div className="flex flex-wrap items-start gap-6">
      <form
        onSubmit={onSubmit}
        noValidate
        className="flex min-w-0 flex-[999_1_560px] flex-col gap-[22px] rounded-card border border-line bg-card px-[22px] py-5"
      >
        <div>
          <div className="text-sm text-muted">العميل</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
            <Link href={`/customers/${customer.id}`} className="text-lg font-semibold text-heading hover:underline">
              {customer.name}
            </Link>
            <span className="num text-muted">{customer.number}</span>
            <Link href="/finance/pay" className="text-sm text-info hover:underline">
              عميل ثاني
            </Link>
          </div>
        </div>

        <fieldset className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
          <legend className="mb-2 font-medium text-heading">على أي ذمة؟</legend>
          {receivables.length === 0 && (
            <Note tone="info">ما على العميل ذمم مفتوحة. الدفعة بتنحفظ كرصيد إله إذا علّمتي «الزيادة رصيد للعميل».</Note>
          )}
          {receivables.map((r) => (
            <label
              key={r.id}
              className={`flex cursor-pointer items-center gap-3.5 rounded-card border px-4 py-3.5 ${
                target === r.id ? "border-brand" : "border-line"
              }`}
            >
              <input
                type="radio"
                name="receivable"
                value={r.id}
                checked={target === r.id}
                onChange={() => setTarget(r.id)}
                className="size-5 shrink-0 accent-ink"
              />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">
                  <span className="num">{r.number}</span> · {r.description}
                </div>
                <div className="text-sm text-muted">
                  {r.status === "overdue" && r.overdueDays ? (
                    <span className="text-danger">
                      متأخرة <span className="num">{formatCount(r.overdueDays)}</span> يوم
                    </span>
                  ) : (
                    <>
                      الاستحقاق <span className="num">{formatDate(r.dueOn)}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="text-end text-sm">
                باقي <MoneyText value={r.remaining} tone={r.status === "overdue" ? "danger" : undefined} />
              </div>
            </label>
          ))}
          {receivables.length > 1 && (
            <label
              className={`flex cursor-pointer items-center gap-3.5 rounded-card border px-4 py-3.5 ${
                target === AUTO ? "border-brand" : "border-line"
              }`}
            >
              <input
                type="radio"
                name="receivable"
                value={AUTO}
                checked={target === AUTO}
                onChange={() => setTarget(AUTO)}
                className="size-5 shrink-0 accent-ink"
              />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">توزيع على أكثر من ذمة</div>
                <div className="text-sm text-muted">النظام بيوزّع من الأقدم استحقاقًا للأحدث</div>
              </div>
            </label>
          )}
        </fieldset>

        <FormGrid min={220}>
          <MoneyField
            label="المبلغ"
            required
            large
            value={amount}
            onChange={setAmount}
            onBlur={touch("amount")}
            currency={currency}
            error={errorFor("amount")}
            hint="ما بيقبل أكثر من المتبقي إلا كرصيد للعميل"
          />
          {target === AUTO ? (
            <SelectField
              label="العملة"
              value={autoCurrency}
              onChange={(e) => setAutoCurrency(e.target.value as Money["currency"])}
              options={CURRENCIES}
              error={errorFor("currency")}
            />
          ) : (
            <TextField label="العملة" value={CURRENCIES.find((c) => c.value === currency)?.label ?? currency} readOnly hint="نفس عملة الذمة" />
          )}

          <RadioChips
            full
            label="مين دفع؟"
            name="payer"
            value={payerKind}
            onChange={(v) => setPayerKind(v as "customer" | "other")}
            options={[
              { value: "customer", label: "العميل نفسه" },
              { value: "other", label: "شخص ثاني عنه" },
            ]}
            hint="بيطلع بكشف الحساب وبالوصل"
          />
          {payerKind === "other" && (
            <>
              <TextField
                label="اسم الدافع"
                required
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                onBlur={touch("payerName")}
                error={errorFor("payerName")}
                placeholder="مثلًا: سامي عودة"
                maxLength={150}
              />
              <SelectField
                label="صلته بالعميل"
                value={payerRelation}
                onChange={(e) => setPayerRelation(e.target.value)}
                options={RELATIONS}
                placeholder="اختاري"
              />
              <PhoneInput label="موبايل الدافع" hint="اختياري" value={payerPhone} onChange={setPayerPhone} error={errorFor("payerPhone")} />
            </>
          )}

          <RadioChips
            full
            label="طريقة الدفع"
            name="method"
            value={method}
            onChange={(v) => setMethod(v as PaymentMethod)}
            options={METHODS}
          />
          {method === "cheque" && (
            <>
              <TextField label="رقم الشيك" value={chequeNo} onChange={(e) => setChequeNo(e.target.value)} inputMode="numeric" maxLength={30} />
              <TextField label="البنك" value={bank} onChange={(e) => setBank(e.target.value)} maxLength={60} />
              <DateField label="تاريخ الشيك" value={chequeDue} onChange={(e) => setChequeDue(e.target.value)} hint="إذا مؤجّل" />
            </>
          )}
          {(method === "transfer" || method === "card") && (
            <TextField
              label={method === "transfer" ? "رقم التحويل" : "رقم العملية"}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              maxLength={60}
              hint="اختياري"
            />
          )}

          <DateField
            label="التاريخ والوقت"
            withTime
            value={paidAt}
            onChange={(e) => setPaidAt(e.target.value)}
            error={errorFor("paidAt")}
            hint="فاضي = هلّق. للدفعة القديمة اكتبي تاريخها"
          />
          <CheckboxField
            label="الزيادة رصيد للعميل"
            checked={asCredit}
            onChange={(e) => setAsCredit(e.target.checked)}
            hint="إذا دفع أكثر من المتبقي"
          />
        </FormGrid>

        {ledgers.length > 0 && (
          <FormSection title="المرجع الورقي" description="رقم السند بالدفتر، عشان نلاقيه بالورق.">
            <FormGrid min={140}>
              <TextField
                label="رقم السند"
                value={receiptNo}
                onChange={(e) => setReceiptNo(e.target.value)}
                inputMode="numeric"
                maxLength={30}
                error={errorFor("receiptNo")}
              />
              <SelectField
                label="الدفتر"
                value={ledgerId}
                onChange={(e) => setLedgerId(e.target.value)}
                options={ledgers.map((l) => ({ value: l.id, label: `دفتر ${l.number}${l.label ? ` · ${l.label}` : ""}` }))}
              />
              <TextField
                label="الصفحة"
                value={page}
                onChange={(e) => setPage(e.target.value.replace(/\D/g, ""))}
                onBlur={touch("page")}
                inputMode="numeric"
                maxLength={5}
                error={errorFor("page")}
              />
              <TextField
                label="السطر"
                value={line}
                onChange={(e) => setLine(e.target.value.replace(/\D/g, ""))}
                onBlur={touch("line")}
                inputMode="numeric"
                maxLength={4}
                placeholder="اختياري"
                error={errorFor("line")}
              />
            </FormGrid>
          </FormSection>
        )}

        <TextArea label="ملاحظات" value={note} onChange={(e) => setNote(e.target.value)} placeholder="اختياري" maxLength={1000} />

        <FileDrop
          label="صورة الدفعة (اختياري)"
          hint="صورة السند أو الشيك أو التحويل. بتنحفظ مع الدفعة كاملة، بدون قص."
          files={photo}
          onChange={setPhoto}
          multiple={false}
          camera
        />

        {formError && (
          <Note tone="danger" role="alert">
            {formError}
          </Note>
        )}

        <FormActions>
          <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري الحفظ…">
            حفظ الدفعة
          </Button>
          <Link href="/finance" className={buttonClass("secondary")}>
            إلغاء
          </Link>
        </FormActions>
      </form>

      <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4" aria-live="polite">
        <section className="rounded-card border border-gold bg-ink px-[22px] py-5 text-on-ink">
          <div className="text-on-ink-muted">ملخص قبل الحفظ</div>
          {preview ? (
            <>
              <div className="mt-4 flex justify-between gap-3">
                <span className="text-on-ink-muted">المتبقي قبل</span>
                <MoneyText value={preview.remainingBefore} />
              </div>
              <div className="mt-2.5 flex justify-between gap-3">
                <span className="text-on-ink-muted">الدفعة</span>
                <span className="text-[#9FE1BF]">
                  − <MoneyText value={{ amount, currency }} />
                </span>
              </div>
              {preview.allocations.length > 1 && (
                <ul className="mt-2.5 space-y-1 text-sm text-on-ink-muted">
                  {preview.allocations.map((a) => (
                    <li key={a.receivableId} className="flex justify-between gap-3">
                      <span className="num">{a.number}</span>
                      <MoneyText value={a.amount} className="font-normal" />
                    </li>
                  ))}
                </ul>
              )}
              {preview.credit.amount !== "0.00" && (
                <div className="mt-2.5 flex justify-between gap-3">
                  <span className="text-on-ink-muted">رصيد للعميل</span>
                  <MoneyText value={preview.credit} />
                </div>
              )}
              <div className="mt-3.5 flex items-baseline justify-between gap-3 border-t border-white/15 pt-3.5">
                <span>المتبقي بعد</span>
                <MoneyText value={preview.remainingAfter} className="text-[28px] text-gold" />
              </div>
            </>
          ) : (
            <p className="mt-4 text-on-ink-muted">اكتبي المبلغ، والملخص بيطلع هون من النظام نفسه.</p>
          )}
          <div className="mt-2.5 text-[13px] text-on-ink-muted">مستلم: {receiverName} · بينطبع وصل بعد الحفظ</div>
        </section>
        <Note tone="warn">
          الدفعة بعد الحفظ ما بتنحذف ولا بتتعدّل. إذا صار غلط، المدير بيعمل تصحيح، وبيكتب السبب، والأصل بيضل محفوظ.
        </Note>
      </aside>
    </div>
  );
}

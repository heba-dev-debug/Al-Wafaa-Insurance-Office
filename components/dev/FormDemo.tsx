"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { CheckboxField, DateField, SelectField, TextArea, TextField } from "@/components/Field";
import { FileDrop } from "@/components/FileDrop";
import { FormActions, FormGrid, FormSection } from "@/components/FormSection";
import { MoneyField } from "@/components/MoneyField";
import { RadioChips } from "@/components/RadioChips";
import type { Money } from "@/lib/queries/types";

// A made-up payment form for /dev/ui: errors after leaving a field, "جاري الحفظ…",
// and an error that comes back from the "server" for one field (BUILD.md: النماذج).

type Values = {
  name: string;
  amount: string;
  currency: Money["currency"];
  method: string;
  paidAt: string;
  book: string;
  receipt: string;
  notes: string;
  print: boolean;
};

const EMPTY: Values = {
  name: "",
  amount: "",
  currency: "ILS",
  method: "cash",
  paidAt: "2026-10-28T11:05",
  book: "",
  receipt: "",
  notes: "",
  print: true,
};

function validate(v: Values): Partial<Record<keyof Values, string>> {
  const e: Partial<Record<keyof Values, string>> = {};
  if (!v.name.trim()) e.name = "اسم الدافع لازم ينكتب.";
  if (!v.amount) e.amount = "المبلغ لازم ينكتب.";
  else if (/^0+\.0+$/.test(v.amount)) e.amount = "المبلغ لازم يكون أكبر من صفر.";
  if (!v.book) e.book = "اختيار الدفتر لازم.";
  if (!v.receipt.trim()) e.receipt = "رقم السند لازم ينكتب.";
  return e;
}

export function FormDemo() {
  const [values, setValues] = useState<Values>(EMPTY);
  const [touched, setTouched] = useState<Partial<Record<keyof Values, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [files, setFiles] = useState<File[]>([]);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  const errors = validate(values);
  const show = (k: keyof Values) => serverErrors[k] ?? (touched[k] ? errors[k] : undefined);
  const set = <K extends keyof Values>(k: K, v: Values[K]) => {
    setValues((prev) => ({ ...prev, [k]: v }));
    setServerErrors((prev) => ({ ...prev, [k]: undefined }));
  };
  const blur = (k: keyof Values) => () => setTouched((t) => ({ ...t, [k]: true }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched({ name: true, amount: true, book: true, receipt: true });
    if (Object.keys(errors).length) return;
    setPending(true);
    await new Promise((r) => setTimeout(r, 1200));
    setPending(false);
    if (values.receipt.trim() === "4418") {
      setServerErrors({ receipt: "السند 4418 مسجّل على دفعة ثانية بنفس الدفتر." });
      return;
    }
    setSent(JSON.stringify({ ...values, files: files.map((f) => `${f.name} (${f.type}, ${f.size} B)`) }, null, 2));
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-[22px]">
      <FormGrid>
        <TextField
          label="اسم الدافع"
          required
          value={values.name}
          onChange={(e) => set("name", e.target.value)}
          onBlur={blur("name")}
          error={show("name")}
          placeholder="مثلًا: سامي عودة"
        />
        <MoneyField
          label="المبلغ"
          required
          large
          currency={values.currency}
          value={values.amount}
          onChange={(a) => set("amount", a)}
          onBlur={blur("amount")}
          error={show("amount")}
          hint="بيقبل 1,250.50 أو أرقام عربية"
        />
        <SelectField
          label="العملة"
          value={values.currency}
          onChange={(e) => set("currency", e.target.value as Money["currency"])}
          options={[
            { value: "ILS", label: "شيكل ₪" },
            { value: "JOD", label: "دينار" },
            { value: "USD", label: "دولار" },
          ]}
        />
        <DateField
          label="التاريخ والوقت"
          withTime
          value={values.paidAt}
          onChange={(e) => set("paidAt", e.target.value)}
          hint="بتوقيت فلسطين"
        />
        <RadioChips
          full
          label="طريقة الدفع"
          name="method"
          value={values.method}
          onChange={(v) => set("method", v)}
          options={[
            { value: "cash", label: "نقدي" },
            { value: "transfer", label: "تحويل" },
            { value: "cheque", label: "شيك" },
            { value: "card", label: "بطاقة" },
            { value: "wallet", label: "محفظة (معطّل)", disabled: true },
          ]}
        />
      </FormGrid>

      <FormSection title="المرجع الورقي" description="الرقم اللي على السند الورقي، عشان نلاقيه بالدفتر.">
        <FormGrid min={160}>
          <TextField
            label="رقم السند"
            required
            inputMode="numeric"
            value={values.receipt}
            onChange={(e) => set("receipt", e.target.value)}
            onBlur={blur("receipt")}
            error={show("receipt")}
            hint="جرّبوا 4418 لخطأ من السيرفر"
          />
          <SelectField
            label="الدفتر"
            required
            placeholder="اختيار الدفتر"
            value={values.book}
            onChange={(e) => set("book", e.target.value)}
            onBlur={blur("book")}
            error={show("book")}
            options={[
              { value: "b7", label: "دفتر 7 · سندات قبض" },
              { value: "b8", label: "دفتر 8 · سندات قبض" },
            ]}
          />
          <TextField label="الصفحة" inputMode="numeric" placeholder="اختياري" disabled hint="معطّلة للتجربة" />
        </FormGrid>
        <div className="mt-4">
          <FileDrop label="صورة السند" files={files} onChange={setFiles} camera />
        </div>
      </FormSection>

      <FormGrid>
        <TextArea full label="ملاحظات" placeholder="اختياري" value={values.notes} onChange={(e) => set("notes", e.target.value)} />
        <CheckboxField full label="اطبع الوصل بعد الحفظ" checked={values.print} onChange={(e) => set("print", e.target.checked)} />
      </FormGrid>

      <FormActions>
        <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري الحفظ…">
          حفظ الدفعة
        </Button>
        <Button
          onClick={() => {
            setValues(EMPTY);
            setTouched({});
            setServerErrors({});
            setFiles([]);
            setSent(null);
          }}
        >
          تفريغ
        </Button>
      </FormActions>

      {sent && (
        <div className="rounded-[12px] border border-note-info-border bg-note-info-bg p-4">
          <p className="mb-2 text-sm font-medium text-info">هاد اللي كان رح يروح للسيرفر:</p>
          <pre dir="ltr" className="overflow-x-auto text-start text-xs">
            {sent}
          </pre>
        </div>
      )}
    </form>
  );
}

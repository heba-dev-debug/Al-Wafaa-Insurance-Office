"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, buttonClass } from "@/components/Button";
import { DateField, SelectField, TextArea, TextField } from "@/components/Field";
import { FormActions, FormGrid } from "@/components/FormSection";
import { MoneyField } from "@/components/MoneyField";
import { Note } from "@/components/Note";
import { addDebt } from "@/lib/actions/finance";
import type { Money } from "@/lib/queries/types";

// «إضافة دين»: money the customer owes the office, added on top of what they owe already.
// It becomes an open receivable of its own, so their balance goes up and it waits to be paid.

const CURRENCIES: { value: Money["currency"]; label: string }[] = [
  { value: "ILS", label: "شيكل ₪" },
  { value: "JOD", label: "دينار" },
  { value: "USD", label: "دولار $" },
];

export function DebtForm({ customer }: { customer: { id: string; number: string; name: string } }) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Money["currency"]>("ILS");
  const [description, setDescription] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const local: Record<string, string> = {};
    if (!amount) local.amount = "اكتبي المبلغ.";
    if (description.trim().length < 2) local.description = "اكتبي على شو الدين.";
    setErrors(local);
    if (Object.keys(local).length) {
      setFormError("في خانات بدها تتعبّى قبل الحفظ.");
      return;
    }
    setPending(true);
    setFormError(null);
    const result = await addDebt({ customerId: customer.id, amount, currency, description, dueOn: dueOn || null, notes: notes || null });
    if (result.ok) {
      router.push(`/customers/${customer.id}?debt=${encodeURIComponent(result.data.number)}`);
      router.refresh();
      return;
    }
    setPending(false);
    setFormError(result.error.message);
    if (result.error.field) setErrors({ [result.error.field]: result.error.message });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-[720px] flex-col gap-[22px] rounded-card border border-line bg-card px-[22px] py-5">
      <div>
        <div className="text-muted">دين جديد على</div>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
          <Link href={`/customers/${customer.id}`} className="text-lg font-semibold text-heading hover:underline">
            {customer.name}
          </Link>
          <span className="num text-muted">{customer.number}</span>
        </div>
      </div>

      <Note tone="info">المبلغ بينضاف على اللي عليه، وبيضل مفتوح عليه لحد ما يدفعه.</Note>

      <FormGrid min={220}>
        <MoneyField label="المبلغ" required large value={amount} onChange={setAmount} currency={currency} error={errors.amount} />
        <SelectField
          label="العملة"
          value={currency}
          onChange={(e) => setCurrency(e.target.value as Money["currency"])}
          options={CURRENCIES}
          error={errors.currency}
        />
        <TextField
          full
          label="على شو الدين؟"
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="مثلًا: فرق تأمين، رسوم ترخيص، مبلغ قديم"
          maxLength={300}
          error={errors.description}
        />
        <DateField label="تاريخ الدين" hint="فاضي = اليوم" value={dueOn} onChange={(e) => setDueOn(e.target.value)} error={errors.dueOn} />
      </FormGrid>

      <TextArea label="ملاحظات" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="اختياري" maxLength={1000} />

      {formError && (
        <Note tone="danger" role="alert">
          {formError}
        </Note>
      )}

      <FormActions>
        <Button type="submit" variant="primary" pending={pending} pendingLabel="جاري الحفظ…">
          حفظ الدين
        </Button>
        <Link href={`/customers/${customer.id}`} className={buttonClass("secondary")}>
          إلغاء
        </Link>
      </FormActions>
    </form>
  );
}

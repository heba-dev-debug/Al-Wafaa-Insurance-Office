"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/Button";
import { DateField, SelectField, TextField } from "@/components/Field";
import { Note } from "@/components/Note";
import { createLedger } from "@/lib/actions/archive";
import type { LedgerKind } from "@/lib/queries/types";

// «دفتر جديد» (5.6): the paper ledger as it is, with the number on its cover.

const KINDS: { value: LedgerKind; label: string }[] = [
  { value: "receipts", label: "سندات قبض" },
  { value: "policies", label: "بوالص" },
  { value: "other", label: "غيره" },
];

export function NewLedgerForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<LedgerKind>("receipts");
  const [number, setNumber] = useState("");
  const [label, setLabel] = useState("");
  const [startedOn, setStartedOn] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);

  if (!open) {
    return (
      <Button variant="primary" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => setOpen(true)}>
        دفتر جديد
      </Button>
    );
  }

  return (
    <form
      className="grid w-full basis-full gap-4 rounded-card border border-line bg-card px-[22px] py-5 sm:grid-cols-[repeat(auto-fit,minmax(160px,1fr))]"
      onSubmit={async (e) => {
        e.preventDefault();
        const n = Number(number.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)));
        setPending(true);
        setError(null);
        const result = await createLedger({ kind, number: n, label, startedOn: startedOn || undefined });
        setPending(false);
        if (!result.ok) {
          setError({ message: result.error.message, field: result.error.field });
          return;
        }
        setOpen(false);
        setNumber("");
        setLabel("");
        setStartedOn("");
        router.push(`/archive?ledger=${result.data.id}`);
      }}
    >
      <SelectField label="النوع" required value={kind} options={KINDS} onChange={(e) => setKind(e.target.value as LedgerKind)} />
      <TextField
        label="رقم الدفتر"
        hint="زي ما هو على الغلاف"
        required
        inputMode="numeric"
        value={number}
        error={error?.field === "number" ? error.message : null}
        onChange={(e) => setNumber(e.target.value)}
        className="num"
      />
      <TextField label="اسم أو وصف" value={label} maxLength={100} placeholder="اختياري" onChange={(e) => setLabel(e.target.value)} />
      <DateField label="بلّشنا فيه" value={startedOn} onChange={(e) => setStartedOn(e.target.value)} />
      {error && error.field !== "number" && (
        <div className="sm:col-span-full">
          <Note tone="danger" role="alert">
            {error.message}
          </Note>
        </div>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-full">
        <Button type="submit" variant="primary" pending={pending}>
          احفظي الدفتر
        </Button>
        <Button onClick={() => setOpen(false)} disabled={pending}>
          إلغاء
        </Button>
      </div>
    </form>
  );
}

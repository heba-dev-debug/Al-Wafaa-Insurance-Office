"use client";

import { useRouter } from "next/navigation";
import { Printer } from "lucide-react";
import { Button } from "@/components/Button";
import { ConfirmInline } from "@/components/ConfirmInline";
import { reversePayment } from "@/lib/actions/finance";

// Print the receipt (5.3), and the correction for those with finance_correct (5.4).

export function PrintButton({ label = "اطبعي الوصل" }: { label?: string }) {
  return (
    <Button variant="primary" icon={<Printer className="size-4" aria-hidden="true" />} onClick={() => window.print()}>
      {label}
    </Button>
  );
}

export function ReverseButton({ paymentId }: { paymentId: string }) {
  const router = useRouter();
  return (
    <ConfirmInline
      label="تصحيح الدفعة"
      confirmLabel="صحّحي الدفعة"
      requireReason
      reasonLabel="سبب التصحيح"
      warning="الدفعة بتضل محفوظة ومعلّمة «مصحّحة»، وما بتنحسب بالمتبقي. إذا في دفعة صحيحة، سجّليها بعدها."
      onConfirm={async (reason) => {
        const result = await reversePayment(paymentId, reason);
        if (!result.ok) return { ok: false, message: result.error.message };
        router.refresh();
        return { ok: true };
      }}
    />
  );
}

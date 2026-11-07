"use client";

import { useRouter } from "next/navigation";
import { ConfirmInline } from "@/components/ConfirmInline";
import { cancelPolicy } from "@/lib/actions/policies";

/** "إلغاء البوليصة" with the reason required (D-20). */
export function CancelPolicy({ policyId }: { policyId: string }) {
  const router = useRouter();
  return (
    <ConfirmInline
      label="إلغاء البوليصة"
      confirmLabel="ألغي البوليصة"
      variant="danger"
      requireReason
      reasonLabel="سبب الإلغاء"
      warning="الإلغاء نهائي، وتنبيهاتها بتوقف. الذمة بتضل زي ما هي: إذا لازم ترجيع أو تصحيح، من الذمم والدفعات."
      onConfirm={async (reason) => {
        const res = await cancelPolicy(policyId, reason);
        if (!res.ok) return { ok: false, message: res.error.message };
        router.refresh();
        return { ok: true };
      }}
    />
  );
}

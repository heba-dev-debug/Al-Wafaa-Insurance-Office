"use client";

import { useRouter } from "next/navigation";
import { ConfirmInline } from "@/components/ConfirmInline";
import { archiveCustomer } from "@/lib/actions/customers";

/** "أرشفة العميل" with the reason required (D-16, BUILD.md: التأكيد). */
export function ArchiveCustomer({ customerId }: { customerId: string }) {
  const router = useRouter();
  return (
    <ConfirmInline
      label="أرشفة العميل"
      confirmLabel="أرشف"
      variant="danger"
      requireReason
      reasonLabel="سبب الأرشفة"
      warning="العميل بيختفي من القوائم والبحث، وكل سجلاته بتضل محفوظة. ولو كان مكرر، الأحسن الدمج (4.4)."
      onConfirm={async (reason) => {
        const res = await archiveCustomer(customerId, reason);
        if (!res.ok) return { ok: false, message: res.error.message };
        router.push("/customers");
        return { ok: true };
      }}
    />
  );
}

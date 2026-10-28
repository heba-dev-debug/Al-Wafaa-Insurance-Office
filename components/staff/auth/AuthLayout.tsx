import type { ReactNode } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";

// The sign-in frame from the design: the ink panel with the brand on one side, the form on the other.
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-wrap">
      <div className="flex flex-[1_1_420px] flex-col justify-between gap-10 bg-ink px-6 py-8 text-on-ink sm:p-14">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-[12px] bg-ink-2 text-gold">
            <ShieldCheck className="size-[26px]" strokeWidth={1.7} aria-hidden="true" />
          </span>
          <span>
            <span className="block text-[19px] font-bold">مكتب الوفاء</span>
            <span className="block text-sm text-on-ink-faint">للتأمين</span>
          </span>
        </div>
        <div>
          <p className="max-w-[460px] text-[26px] leading-[1.35] font-semibold sm:text-[38px]">
            كل عميل، كل بوليصة، وكل شيكل، بمكان واحد.
          </p>
          <p className="mt-3.5 max-w-[440px] text-base leading-[1.7] text-on-ink-muted sm:text-[16px]">
            تنبيهات قبل الانتهاء، متابعة لحد التجديد، وكل دفعة مربوطة بسندها بالدفتر.
          </p>
        </div>
        <p className="hidden items-center gap-2.5 text-sm text-on-ink-faint sm:flex">
          <KeyRound className="size-[18px] text-gold" strokeWidth={1.7} aria-hidden="true" />
          اتصال مشفّر · نسخة احتياطية كل يوم
        </p>
      </div>
      <main className="flex flex-[1_1_420px] items-center justify-center px-6 py-10">
        <div className="w-full max-w-[400px]">{children}</div>
      </main>
    </div>
  );
}

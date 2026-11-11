import { ShieldCheck } from "lucide-react";
import { DateText } from "@/components/DateText";
import { MoneyText } from "@/components/MoneyText";
import { OfficeWhatsapp } from "@/components/portal/ConfirmView";
import { PortalDocCard, SOON_DAYS } from "@/components/portal/PortalDocCard";
import { RenewButton } from "@/components/portal/RenewButton";
import type { PortalOpen } from "@/lib/queries/types";

// The customer portal (9.2, D-27), on the design's second phone: «أهلًا …», what's left to pay,
// their documents (with «بدي أجدد» on the expired and the near, 9.3), their payments, and «تواصل مع
// المكتب على واتساب». Phone first, and it works on a computer. Besides asking to renew, the
// customer changes nothing here.

const METHOD = { cash: "نقدي", cheque: "شيك", transfer: "تحويل", card: "بطاقة" };

export function PortalView({ token, portal }: { token: string; portal: Extract<PortalOpen, { state: "ok" }> }) {
  return (
    <div className="flex min-h-screen justify-center bg-ground">
      <div className="flex w-full max-w-[460px] flex-col">
        <header className="bg-ink px-5 pt-6 pb-5 text-on-ink">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="size-[22px] text-gold" strokeWidth={1.7} aria-hidden="true" />
            <span className="font-semibold">{portal.office}</span>
          </div>
          <h1 className="mt-4 text-[22px] font-semibold">أهلًا {portal.firstName}</h1>
          <div className="mt-3.5 flex flex-col gap-2">
            {portal.remaining.length ? (
              portal.remaining.map((m) => (
                <div key={m.currency} className="flex items-center justify-between gap-3 rounded-[14px] bg-ink-3 px-4 py-3.5">
                  <span className="text-on-ink-muted">المبلغ المتبقي عليك</span>
                  <MoneyText value={m} className="text-[22px] text-gold" />
                </div>
              ))
            ) : (
              <div className="rounded-[14px] bg-ink-3 px-4 py-3.5 text-on-ink-muted">ما عليك ولا مبلغ.</div>
            )}
          </div>
        </header>

        <main className="flex flex-1 flex-col gap-6 px-4 py-5">
          <section aria-labelledby="docs" className="flex flex-col gap-3">
            <h2 id="docs" className="font-semibold text-ink">
              وثائقك
            </h2>
            {portal.documents.length ? (
              portal.documents.map((d) => (
                <PortalDocCard key={`${d.kind}-${d.id}`} doc={d}>
                  {d.daysLeft <= SOON_DAYS && <RenewButton token={token} doc={d} />}
                </PortalDocCard>
              ))
            ) : (
              <p className="rounded-card border border-line bg-card px-4 py-4 text-muted">ما في وثائق سارية مسجّلة إلك هلّق.</p>
            )}
          </section>

          {portal.payments.length > 0 && (
            <section aria-labelledby="payments" className="flex flex-col gap-3">
              <h2 id="payments" className="font-semibold text-ink">
                دفعاتك
              </h2>
              <ul className="divide-y divide-line rounded-card border border-line bg-card">
                {portal.payments.map((p, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className="text-ink-2">
                      <DateText value={p.paidAt} /> · {METHOD[p.method]}
                    </span>
                    <MoneyText value={p.amount} tone="ok" />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <p className="text-center text-[12.5px] text-muted">هاي الصفحة إلك إنت بس. إذا في إشي مش مزبوط، احكينا.</p>
        </main>

        {portal.officeWhatsapp && (
          <footer className="sticky bottom-0 border-t border-line bg-card px-4 pt-3 pb-5">
            <OfficeWhatsapp phone={portal.officeWhatsapp} />
          </footer>
        )}
      </div>
    </div>
  );
}

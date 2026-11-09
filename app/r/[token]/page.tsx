import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { ConfirmView, OfficeWhatsapp } from "@/components/portal/ConfirmView";
import { getConfirmation } from "@/lib/queries/confirm";

// /r/[token]: the link at the end of every reminder (6.6, D-23). Public, phone first. Never
// indexed, and no referrer, so the token doesn't leak to any site the page links to.
export const metadata: Metadata = {
  title: "تأكيد · مكتب الوفاء للتأمين",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

function Frame({ office, children }: { office: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen justify-center bg-ground">
      <div className="flex w-full max-w-[460px] flex-col">
        <header className="flex items-center gap-3 bg-ink px-5 py-5 text-on-ink">
          <span className="flex size-11 items-center justify-center rounded-[12px] bg-ink-2 text-gold">
            <ShieldCheck className="size-[26px]" strokeWidth={1.7} aria-hidden="true" />
          </span>
          <span className="text-[17px] font-semibold">{office}</span>
        </header>
        <main className="flex-1 px-4 py-6">{children}</main>
      </div>
    </div>
  );
}

export default function Page({ params }: PageProps<"/r/[token]">) {
  return (
    <Suspense
      fallback={
        <Frame office="مكتب الوفاء للتأمين">
          <div className="h-64" aria-busy="true" />
        </Frame>
      }
    >
      <Confirm params={params} />
    </Suspense>
  );
}

async function Confirm({ params }: Pick<PageProps<"/r/[token]">, "params">) {
  const { token } = await params;
  const c = await getConfirmation(token);

  if (c.state !== "ok") {
    return (
      <Frame office={c.office ?? "مكتب الوفاء للتأمين"}>
        <div className="flex flex-col gap-5">
          <div className="rounded-card border border-line bg-card px-4 py-6 text-center">
            <p className="text-lg font-semibold text-ink">{c.state === "expired" ? "هاد الرابط انتهى" : "الرابط مش صحيح"}</p>
            <p className="mt-2 text-muted">
              {c.state === "expired"
                ? "الروابط بتضل 30 يوم، أو لحد ما تتجدد الوثيقة. إذا بدك اشي، احكينا على واتساب."
                : "تأكد إنك فاتح الرابط كامل زي ما وصلك، أو احكينا على واتساب."}
            </p>
          </div>
          <OfficeWhatsapp phone={c.officeWhatsapp} />
        </div>
      </Frame>
    );
  }

  return (
    <Frame office={c.office}>
      <ConfirmView
        token={token}
        firstName={c.firstName}
        document={c.document}
        detail={c.detail}
        expiresOn={c.expiresOn}
        daysLeft={c.daysLeft}
        answered={c.answered}
        officeWhatsapp={c.officeWhatsapp}
      />
    </Frame>
  );
}

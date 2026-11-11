import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { OfficeWhatsapp } from "@/components/portal/ConfirmView";
import { openPortal } from "@/lib/queries/portal";

// /c/[token]: the customer's own link (9.1, D-27). Public, phone first, never indexed, and no
// referrer, so the token doesn't leak. Every open is counted (portal_open). 9.2 fills the page.
export const metadata: Metadata = {
  title: "صفحتي · مكتب الوفاء للتأمين",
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

export default function Page({ params }: PageProps<"/c/[token]">) {
  return (
    <Suspense
      fallback={
        <Frame office="مكتب الوفاء للتأمين">
          <div className="h-64" aria-busy="true" />
        </Frame>
      }
    >
      <Portal params={params} />
    </Suspense>
  );
}

async function Portal({ params }: Pick<PageProps<"/c/[token]">, "params">) {
  const { token } = await params;
  const p = await openPortal(token);

  if (p.state !== "ok") {
    return (
      <Frame office={p.office ?? "مكتب الوفاء للتأمين"}>
        <div className="flex flex-col gap-5">
          <div className="rounded-card border border-line bg-card px-4 py-6 text-center">
            <p className="text-lg font-semibold text-ink">الرابط مش شغّال</p>
            <p className="mt-2 text-muted">ممكن يكون في رابط أجدد إلك، أو انلغى. تواصل مع المكتب على واتساب وببعتولك رابط جديد.</p>
          </div>
          <OfficeWhatsapp phone={p.officeWhatsapp} />
        </div>
      </Frame>
    );
  }

  return (
    <Frame office={p.office}>
      <div className="flex flex-col gap-5">
        <div className="rounded-card border border-line bg-card px-4 py-6">
          <p className="text-lg font-semibold text-ink">أهلًا {p.firstName}</p>
          <p className="mt-2 text-muted">هاي صفحتك الخاصة عند المكتب. قريبًا بتشوف هون وثائقك ومواعيد انتهائها ودفعاتك.</p>
        </div>
        <OfficeWhatsapp phone={p.officeWhatsapp} />
      </div>
    </Frame>
  );
}

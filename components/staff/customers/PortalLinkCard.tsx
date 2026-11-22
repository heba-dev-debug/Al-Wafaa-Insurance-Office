"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Link2, LoaderCircle } from "lucide-react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ConfirmInline } from "@/components/ConfirmInline";
import { DateText } from "@/components/DateText";
import { Note } from "@/components/Note";
import { revokePortalLink, sendPortalLink } from "@/lib/actions/customers";
import type { PortalLinkState } from "@/lib/queries/types";
import { isTouchDevice } from "@/lib/touch";

// The customer's portal link (9.1, D-27) on their file: whether one works and how often it was
// opened, «ابعت رابط البوابة» (a new link on WhatsApp; the old one stops), and «إلغاء الرابط»
// for the manager.

export function PortalLinkCard({ customerId, link, canRevoke }: { customerId: string; link: PortalLinkState | null; canRevoke: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readyUrl, setReadyUrl] = useState<string | null>(null);

  async function send() {
    setError(null);
    setReadyUrl(null);
    setPending(true);
    // On a computer: open the tab now, on the click itself, so the browser doesn't block it.
    // On a phone that tab stays blank (lib/touch.ts), so the link is shown to tap instead.
    const touch = isTouchDevice();
    const tab = touch ? null : window.open("", "_blank");
    const res = await sendPortalLink(customerId);
    setPending(false);
    if (!res.ok) {
      tab?.close();
      setError(res.error.message);
      return;
    }
    if (touch) setReadyUrl(res.data.url);
    else if (tab) {
      tab.opener = null;
      tab.location.href = res.data.url;
    } else window.location.href = res.data.url;
    router.refresh();
  }

  return (
    <Card>
      <div className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 font-semibold text-heading">
          <Link2 className="size-[18px] text-muted" aria-hidden="true" />
          رابط البوابة
        </h2>
        {link ? (
          <p className="text-[13.5px] text-heading-2">
            انبعت <DateText value={link.sentAt} /> ·{" "}
            {link.openCount ? (
              <>
                انفتح <span className="num">{link.openCount}</span> {link.openCount === 1 ? "مرة" : "مرات"}، آخر مرة{" "}
                <DateText value={link.lastOpenedAt ?? link.sentAt} />
              </>
            ) : (
              "لسا ما انفتح"
            )}
          </p>
        ) : (
          <p className="text-[13.5px] text-muted">ما في رابط شغّال. العميل بيشوف وثائقه ودفعاته من الرابط بدون حساب.</p>
        )}
        <Button
          variant="secondary"
          onClick={send}
          disabled={pending}
          icon={pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : undefined}
        >
          {link ? "ابعت رابط جديد على واتساب" : "ابعت رابط البوابة على واتساب"}
        </Button>
        {readyUrl && (
          <a
            href={readyUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setReadyUrl(null)}
            className="inline-flex min-h-control items-center justify-center gap-2 rounded-control bg-ok px-4 font-medium text-white"
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            افتح واتساب وابعت الرابط
          </a>
        )}
        {link && <p className="text-[12.5px] text-muted">الرابط الجديد بيوقّف القديم.</p>}
        {link && canRevoke && (
          <ConfirmInline
            label="إلغاء الرابط"
            confirmLabel="ألغي الرابط"
            warning="الرابط بيوقف هلّق، والعميل ما بيقدر يفتح البوابة لحد ما تبعتيله رابط جديد."
            onConfirm={async () => {
              const res = await revokePortalLink(customerId);
              if (!res.ok) return { ok: false, message: res.error.message };
              router.refresh();
              return { ok: true };
            }}
          />
        )}
        {error && (
          <Note tone="danger" role="alert">
            {error}
          </Note>
        )}
      </div>
    </Card>
  );
}

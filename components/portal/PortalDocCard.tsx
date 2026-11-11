import type { ReactNode } from "react";
import { Car, FileText, IdCard } from "lucide-react";
import { DateText } from "@/components/DateText";
import { StatusTag, type StatusTone } from "@/components/StatusTag";
import { daysLeftLabel } from "@/lib/format";
import type { PortalDoc } from "@/lib/queries/types";

// One document on the portal (9.2), as on the design: expired red, within a month orange, else
// green. The days come from the server (D-36). 9.3 adds «بدي أجدد» on the expired and the near.

const ICON = { policy: FileText, vehicle_license: Car, personal_license: IdCard };

export const SOON_DAYS = 30;

function state(daysLeft: number): { tone: StatusTone; label: string; line: string } {
  if (daysLeft < 0) return { tone: "danger", label: "انتهى", line: "انتهى" };
  if (daysLeft <= SOON_DAYS) return { tone: "warn", label: daysLeftLabel(daysLeft), line: "بتنتهي" };
  return { tone: "ok", label: "ساري", line: "لحد" };
}

export function PortalDocCard({ doc, children }: { doc: PortalDoc; children?: ReactNode }) {
  const Icon = ICON[doc.kind];
  const s = state(doc.daysLeft);
  const iconColor = s.tone === "danger" ? "text-danger" : s.tone === "warn" ? "text-warn" : "text-ok";
  return (
    <article className={`rounded-card border bg-card px-4 py-3.5 ${s.tone === "danger" ? "border-danger/30" : "border-line"}`}>
      <div className="flex items-center gap-2">
        <Icon className={`size-5 shrink-0 ${iconColor}`} aria-hidden="true" />
        <h3 className="min-w-0 flex-1 font-semibold text-ink">
          {doc.title}
          {doc.detail && (
            <>
              {" "}
              <bdi dir="ltr" className="num">
                {doc.detail}
              </bdi>
            </>
          )}
        </h3>
        <StatusTag tone={s.tone}>{s.label}</StatusTag>
      </div>
      <p className="mt-1 text-muted">
        {s.line} <DateText value={doc.expiresOn} />
      </p>
      {children}
    </article>
  );
}
